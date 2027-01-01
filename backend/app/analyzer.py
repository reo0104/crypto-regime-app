from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import threading
import time
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
import tshue
import yfinance as yf
from tshue import _code as tshue_code
from tshue import _features as tshue_features
from tshue._segment import in_order as tshue_in_order
from tshue._segment import nearest as tshue_nearest

from app.config import (
    MIN_REQUIRED_BARS,
    RECENT_PERIODS_LIMIT,
    TREND_MA_WINDOW,
    VOLATILITY_WINDOW,
    VOLUME_MA_WINDOW,
    WARN_THRESHOLD_BARS,
    WARMUP_FEATURES,
    WARMUP_SAMPLES,
)
from app.schemas import (
    AnalyzeResponse,
    BatchAnalyzeResponse,
    BatchTickerResult,
    CandlePoint,
    FeatureSetType,
    IntervalType,
    PeriodType,
    SegmentInfo,
    StateSummary,
    TimeValue,
)

JST = timezone(timedelta(hours=9))
DOMINANT_STATE_WARN_RATIO_PCT = 75.0
FX_CACHE_TTL_SECONDS = 300.0

_fx_cache_lock = threading.Lock()
_fx_cache: Dict[str, object] = {"rate": None, "fetched_at": 0.0}


def _extract_quote_currency(display_ticker: str) -> str:
    if "-" in display_ticker:
        return display_ticker.rsplit("-", 1)[-1].upper()
    return "USD"


def _round_jpy(val: float) -> float:
    if val < 100.0:
        return round(val, 2)
    return round(val, 0)


def _get_usdjpy_rate() -> Optional[float]:
    """USD/JPY 参考レートを取得する（5分キャッシュ付き）。"""
    now = time.monotonic()
    with _fx_cache_lock:
        cached_rate = _fx_cache.get("rate")
        fetched_at = float(_fx_cache.get("fetched_at", 0.0))
        if cached_rate is not None and (now - fetched_at) < FX_CACHE_TTL_SECONDS:
            return float(cached_rate)

    rate: Optional[float] = None
    try:
        fx_raw = yf.download(
            "USDJPY=X",
            period="5d",
            interval="1d",
            auto_adjust=True,
            progress=False,
            threads=False,
        )
        if fx_raw is not None and not fx_raw.empty:
            fx_df = _flatten_ohlcv_columns(fx_raw)
            if "Close" in fx_df.columns:
                closes = pd.to_numeric(fx_df["Close"], errors="coerce").dropna()
                if len(closes) > 0:
                    val = float(closes.iloc[-1])
                    if 50.0 < val < 500.0:
                        rate = round(val, 2)
    except Exception:
        rate = None

    if rate is not None:
        with _fx_cache_lock:
            _fx_cache["rate"] = rate
            _fx_cache["fetched_at"] = now
        return rate

    with _fx_cache_lock:
        cached_rate = _fx_cache.get("rate")
        return float(cached_rate) if cached_rate is not None else None


def _is_latest_bar_unconfirmed(
    last_ts: pd.Timestamp, interval: IntervalType
) -> bool:
    """最新バーが未確定（形成中）かどうかを UTC 基準で判定する。"""
    now_utc = datetime.now(timezone.utc)
    ts_dt = last_ts.to_pydatetime()
    if ts_dt.tzinfo is None:
        ts_utc = ts_dt.replace(tzinfo=timezone.utc)
    else:
        ts_utc = ts_dt.astimezone(timezone.utc)

    if interval == "1d":
        return ts_utc.date() >= now_utc.date()
    if interval == "4h":
        return now_utc < (ts_utc + timedelta(hours=4))
    return now_utc < (ts_utc + timedelta(hours=1))

# Yahoo Finance 側で数値ID付きになっている主要仮想通貨のマッピング（表示名 -> Yahoo取得シンボル）
YAHOO_CRYPTO_ALIASES: Dict[str, str] = {
    "SUI-USD": "SUI20947-USD",
    "SUI-JPY": "SUI20947-JPY",
    "APT-USD": "APT21794-USD",
    "ARB-USD": "ARB11841-USD",
    "PEPE-USD": "PEPE24478-USD",
}


def normalize_crypto_symbol(raw_ticker: str) -> str:
    """
    表示用の標準仮想通貨シンボルへ正規化する。
    例:
      BTC -> BTC-USD
      SUI, SUI20947-USD -> SUI-USD
      ETH/USDT, ETHUSDT -> ETH-USD
      BTC/JPY, BTCJPY -> BTC-JPY
    """
    cleaned = raw_ticker.strip().upper().replace("/", "-")
    if not cleaned:
        return cleaned

    # 逆引き（ユーザーが SUI20947-USD を直接入れた場合も表示名は SUI-USD に統一）
    for display_sym, yahoo_sym in YAHOO_CRYPTO_ALIASES.items():
        if cleaned == yahoo_sym:
            return display_sym

    if "-" in cleaned:
        base, quote = cleaned.split("-", 1)
        if quote in ("USDT", "USDC", "BUSD"):
            return f"{base}-USD"
        return f"{base}-{quote}"

    for suffix, mapped in (
        ("USDT", "USD"),
        ("USDC", "USD"),
        ("BUSD", "USD"),
        ("USD", "USD"),
        ("JPY", "JPY"),
    ):
        if cleaned.endswith(suffix) and len(cleaned) > len(suffix) + 1:
            base = cleaned[: -len(suffix)]
            return f"{base}-{mapped}"

    return f"{cleaned}-USD"


def resolve_yahoo_symbol(display_symbol: str) -> str:
    """表示用シンボルから Yahoo Finance 取得用シンボルを解決する。"""
    return YAHOO_CRYPTO_ALIASES.get(display_symbol, display_symbol)


class AnalysisError(Exception):
    """ユーザー入力やデータ取得に起因する400系エラー。"""


def warmup_tshue() -> None:
    """tshue の初回 Numba コンパイルを起動時に完了させる。"""
    rng = np.random.default_rng(42)
    dummy = rng.standard_normal((WARMUP_SAMPLES, WARMUP_FEATURES))
    tshue.segment(dummy)


def _flatten_ohlcv_columns(df: pd.DataFrame) -> pd.DataFrame:
    """yfinance が返す MultiIndex 列を単一階層にフラット化する。"""
    if isinstance(df.columns, pd.MultiIndex):
        level0 = [str(c) for c in df.columns.get_level_values(0)]
        required = {"Open", "High", "Low", "Close", "Volume"}
        if required.issubset(set(level0)):
            df = df.copy()
            df.columns = level0
        else:
            df = df.copy()
            df.columns = [str(c[-1]) for c in df.columns]
    else:
        df = df.copy()
        df.columns = [str(c) for c in df.columns]
    return df


def _clean_ohlcv_frame(raw: pd.DataFrame, display_ticker: str) -> pd.DataFrame:
    """OHLCV を数値化・クリーニングする（仮想通貨1h足は Volume==0 の有効バーが多いため除外しない）。"""
    df = _flatten_ohlcv_columns(raw)
    required_cols = ["Open", "High", "Low", "Close", "Volume"]
    missing_cols = [c for c in required_cols if c not in df.columns]
    if missing_cols:
        raise AnalysisError(
            f"銘柄 '{display_ticker}' のデータに必要な列 ({', '.join(missing_cols)}) が含まれていません。"
        )

    df = df[required_cols].copy()
    for col in required_cols:
        df[col] = pd.to_numeric(df[col], errors="coerce")

    # Volume の欠損は 0 埋めし、OHLC のみ厳格に有効値チェック（仮想通貨1時間足でバー半減を防ぐ）
    df["Volume"] = df["Volume"].fillna(0.0).clip(lower=0.0)
    df = df.dropna(subset=["Open", "High", "Low", "Close"])
    df = df[(df["Open"] > 0) & (df["High"] > 0) & (df["Low"] > 0) & (df["Close"] > 0)]

    df = df.sort_index()
    df = df[~df.index.duplicated(keep="last")]
    return df


def _fetch_ohlcv(
    display_ticker: str, period: PeriodType, interval: IntervalType
) -> Tuple[pd.DataFrame, List[str]]:
    """yfinance から仮想通貨の OHLCV を取得する（4h は 1h からリサンプリング）。"""
    yahoo_symbol = resolve_yahoo_symbol(display_ticker)
    yf_interval = "1h" if interval == "4h" else interval

    try:
        raw = yf.download(
            yahoo_symbol,
            period=period,
            interval=yf_interval,
            auto_adjust=True,
            progress=False,
            threads=False,
        )
    except Exception as exc:
        raise AnalysisError(f"銘柄 '{display_ticker}' のデータ取得に失敗しました: {exc}") from exc

    if raw is None or raw.empty:
        raise AnalysisError(
            f"仮想通貨 '{display_ticker}' の価格データを取得できませんでした。シンボルが正しいか確認してください（例: BTC, ETH, SOL, SUI, ADA, XLM, BTC-JPY）。"
        )

    df = _clean_ohlcv_frame(raw, display_ticker)
    warnings: List[str] = []

    if interval == "4h":
        df = (
            df.resample("4h")
            .agg(
                {
                    "Open": "first",
                    "High": "max",
                    "Low": "min",
                    "Close": "last",
                    "Volume": "sum",
                }
            )
            .dropna(subset=["Open", "High", "Low", "Close"])
        )

    if len(df) < MIN_REQUIRED_BARS:
        raise AnalysisError(
            f"仮想通貨 '{display_ticker}' の有効なデータ件数が不足しています（取得件数: {len(df)}件、最低{MIN_REQUIRED_BARS}件必要）。期間やシンボルを変更してください。"
        )

    # 足間隔の欠損チェック（例: 1h なのに中央値が 90分超など）
    if interval in ("1h", "4h") and len(df) >= 10:
        expected_sec = 3600 if interval == "1h" else 14400
        diffs = df.index.to_series().diff().dropna().dt.total_seconds()
        median_sec = float(diffs.median()) if len(diffs) > 0 else expected_sec
        if median_sec > expected_sec * 1.5:
            warnings.append(
                f"データ取得元の欠損によりバー間隔が想定({interval})より広くなっています（中央値: 約{round(median_sec / 3600, 1)}時間）"
            )

    return df, warnings


def _compute_24h_stats(
    display_ticker: str, df: pd.DataFrame, interval: IntervalType
) -> Tuple[Optional[float], Optional[float], Optional[float]]:
    """現在価格・直近24時間平均・24h乖離率(%)を算出する。"""
    if df.empty:
        return None, None, None

    latest_price = float(df["Close"].iloc[-1])
    ma_24h: Optional[float] = None

    if interval == "1h" and len(df) >= 2:
        ma_24h = float(df["Close"].tail(24).mean())
    elif interval == "4h" and len(df) >= 2:
        ma_24h = float(df["Close"].tail(6).mean())
    else:
        # 日足表示時は直近5日分の1時間足から正確な24h平均を取得
        yahoo_symbol = resolve_yahoo_symbol(display_ticker)
        try:
            h_raw = yf.download(
                yahoo_symbol,
                period="5d",
                interval="1h",
                auto_adjust=True,
                progress=False,
                threads=False,
            )
            if h_raw is not None and not h_raw.empty:
                h_df = _clean_ohlcv_frame(h_raw, display_ticker)
                if len(h_df) >= 2:
                    latest_price = float(h_df["Close"].iloc[-1])
                    ma_24h = float(h_df["Close"].tail(24).mean())
        except Exception:
            ma_24h = None

    if ma_24h is None or ma_24h <= 0:
        return _round_price(latest_price), None, None

    dev_pct = round(((latest_price - ma_24h) / ma_24h) * 100.0, 2)
    return _round_price(latest_price), _round_price(ma_24h), dev_pct


def _build_features(
    df: pd.DataFrame, feature_set: FeatureSetType
) -> Tuple[pd.DataFrame, np.ndarray, pd.Series]:
    """特徴量を作成し、NaN行を切り落とした DataFrame・標準化済み特徴量行列・足別リターン(%)を返す。"""
    close = df["Close"].astype(float)
    volume = df["Volume"].astype(float).clip(lower=0.0)

    log_ret = np.log(close / close.shift(1))
    pct_ret = close.pct_change() * 100.0
    rolling_vol = log_ret.rolling(window=VOLATILITY_WINDOW).std()
    vol_ma = volume.rolling(window=VOLUME_MA_WINDOW).mean()
    rel_vol = np.log((volume + 1.0) / (vol_ma + 1.0))

    feat_dict = {
        "log_return": log_ret,
        "rolling_volatility": rolling_vol,
        "relative_volume": rel_vol,
    }

    if feature_set == "trend":
        ma25 = close.rolling(window=TREND_MA_WINDOW).mean()
        feat_dict["ma25_deviation"] = (close - ma25) / ma25

    feat_df = pd.DataFrame(feat_dict, index=df.index)
    valid_mask = (
        feat_df.notna().all(axis=1)
        & np.isfinite(feat_df).all(axis=1)
        & pct_ret.notna()
    )

    aligned_df = df.loc[valid_mask].copy()
    aligned_feat = feat_df.loc[valid_mask].to_numpy(dtype=np.float64)
    aligned_ret = pct_ret.loc[valid_mask].copy()

    if len(aligned_df) < MIN_REQUIRED_BARS:
        raise AnalysisError(
            f"特徴量計算後の有効なデータ件数が不足しています（{len(aligned_df)}件、最低{MIN_REQUIRED_BARS}件必要）。より長い期間を指定してください。"
        )

    means = np.mean(aligned_feat, axis=0)
    stds = np.std(aligned_feat, axis=0)
    standardized = np.zeros_like(aligned_feat, dtype=np.float64)
    for j in range(aligned_feat.shape[1]):
        if stds[j] > 1e-12:
            standardized[:, j] = (aligned_feat[:, j] - means[j]) / stds[j]
        else:
            standardized[:, j] = 0.0

    return aligned_df, standardized, aligned_ret


def _format_time(ts: pd.Timestamp, interval: IntervalType) -> TimeValue:
    if interval == "1d":
        return ts.strftime("%Y-%m-%d")
    if ts.tzinfo is None:
        return int(ts.replace(tzinfo=timezone.utc).timestamp())
    return int(ts.timestamp())


def _format_period_label(
    start: TimeValue, end: TimeValue, interval: IntervalType
) -> str:
    if interval == "1d":
        return f"{start} ~ {end}"
    s_dt = datetime.fromtimestamp(int(start), tz=JST).strftime("%Y-%m-%d %H:%M")
    e_dt = datetime.fromtimestamp(int(end), tz=JST).strftime("%Y-%m-%d %H:%M")
    return f"{s_dt} ~ {e_dt} JST"


def _is_balanced_split(labels: List[int]) -> bool:
    """2状態以上に分かれ、かつ最大状態の占有率が 92% 未満かを判定する。"""
    if len(labels) == 0:
        return False
    _, counts = np.unique(labels, return_counts=True)
    if len(counts) < 2:
        return False
    return float(counts.max()) / float(len(labels)) < 0.92


def _segment_with_hue(X: np.ndarray) -> List[int]:
    """
    HUE (tshue.segment) で時系列を自動セグメンテーションする。
    1状態へ収束した場合、または単一状態に92%以上偏った場合のみ
    tshue 内部のフレーム統計＋MDLソルバを段階的感度で適用する。
    """
    seg_result = tshue.segment(X)
    best_labels = [int(v) for v in seg_result.labels]
    if _is_balanced_split(best_labels):
        return best_labels

    Xs = tshue_features.standardise(X)
    n = len(Xs)
    hop = max(4, -(-n // 1000))
    m = n // hop
    if Xs.shape[1] == 0 or m < 12:
        return best_labels

    level = Xs[: m * hop].reshape(m, hop, -1)
    F = np.hstack([level.mean(1), np.log(level.std(1) + 1e-2)])
    f_std = F.std(0)
    F = (F - F.mean(0)) / np.where(f_std > 1e-9, f_std, 1.0)

    r = max(2, min(4, m // 10))
    D = tshue_features.distances(F)
    A = tshue_nearest(D, r)
    B = tshue_code.allowed(m, r)
    PA, PB = tshue_code._running(A), tshue_code._running(B)
    least = max(4, m // 30)
    init_lab = np.minimum(np.arange(m) // least, max(m // least, 1) - 1)

    for unit_scale in (0.30, 0.22, 0.15):
        frames, _ = tshue_code._settle(
            A, B, PA, PB, init_lab, least, float(np.sqrt(r)) * unit_scale
        )
        cuts = np.flatnonzero(np.diff(frames)) + 1
        states = tshue_in_order(frames[np.r_[0, cuts]])
        if len(set(int(s) for s in states)) >= 2:
            expanded = [int(v) for v in np.repeat(states, np.diff(np.r_[0, cuts * hop, n]))]
            if _is_balanced_split(expanded):
                return expanded
            if len(set(best_labels)) < 2:
                best_labels = expanded

    return best_labels


def _round_price(val: float) -> float:
    """DOGE 等の低価格コインでも精度が落ちないよう動的丸めを行う。"""
    if val < 1.0:
        return round(val, 6)
    if val < 100.0:
        return round(val, 4)
    return round(val, 2)


def analyze_ticker(
    ticker: str,
    period: PeriodType,
    interval: IntervalType,
    feature_set: FeatureSetType,
) -> AnalyzeResponse:
    normalized_ticker = normalize_crypto_symbol(ticker)
    quote_currency = _extract_quote_currency(normalized_ticker)
    df, fetch_warnings = _fetch_ohlcv(normalized_ticker, period, interval)
    warnings: List[str] = list(fetch_warnings)

    latest_price, ma_24h, deviation_24h_pct = _compute_24h_stats(
        normalized_ticker, df, interval
    )
    usdjpy_rate = _get_usdjpy_rate() if quote_currency == "USD" else None
    latest_price_jpy = (
        _round_jpy(latest_price * usdjpy_rate)
        if quote_currency == "USD" and latest_price is not None and usdjpy_rate is not None
        else None
    )
    ma_24h_jpy = (
        _round_jpy(ma_24h * usdjpy_rate)
        if quote_currency == "USD" and ma_24h is not None and usdjpy_rate is not None
        else None
    )

    aligned_df, X, aligned_ret = _build_features(df, feature_set)
    latest_bar_unconfirmed = _is_latest_bar_unconfirmed(
        aligned_df.index[-1], interval
    )

    if len(aligned_df) < WARN_THRESHOLD_BARS:
        warnings.append(
            f"データ点数が少ないため分割が不安定になる可能性があります（現在 {len(aligned_df)} 本 / 推奨 {WARN_THRESHOLD_BARS} 本以上。統計値は参考程度にご覧ください）"
        )

    labels = _segment_with_hue(X)
    times: List[TimeValue] = [_format_time(ts, interval) for ts in aligned_df.index]

    candles: List[CandlePoint] = []
    for (_, row), time_val, state_id in zip(aligned_df.iterrows(), times, labels):
        candles.append(
            CandlePoint(
                time=time_val,
                open=_round_price(float(row["Open"])),
                high=_round_price(float(row["High"])),
                low=_round_price(float(row["Low"])),
                close=_round_price(float(row["Close"])),
                volume=int(round(float(row["Volume"]))),
                state=state_id,
            )
        )

    segments: List[SegmentInfo] = []
    if candles:
        seg_start_idx = 0
        for i in range(1, len(candles)):
            if candles[i].state != candles[seg_start_idx].state:
                segments.append(
                    SegmentInfo(
                        start_time=candles[seg_start_idx].time,
                        end_time=candles[i - 1].time,
                        state=candles[seg_start_idx].state,
                        bars=i - seg_start_idx,
                    )
                )
                seg_start_idx = i
        segments.append(
            SegmentInfo(
                start_time=candles[seg_start_idx].time,
                end_time=candles[-1].time,
                state=candles[seg_start_idx].state,
                bars=len(candles) - seg_start_idx,
            )
        )

    ret_values = aligned_ret.to_numpy(dtype=np.float64)
    labels_arr = np.asarray(labels, dtype=np.intp)
    unique_states = sorted(set(labels))

    summaries: List[StateSummary] = []
    for state_id in unique_states:
        state_mask = labels_arr == state_id
        state_rets = ret_values[state_mask]
        state_segments = [s for s in segments if s.state == state_id]

        avg_ret = float(np.mean(state_rets)) if len(state_rets) > 0 else 0.0
        vol = float(np.std(state_rets, ddof=1)) if len(state_rets) > 1 else 0.0
        win_rate = float(np.mean(state_rets > 0) * 100.0) if len(state_rets) > 0 else 0.0

        recent_periods = [
            _format_period_label(seg.start_time, seg.end_time, interval)
            for seg in reversed(state_segments[-RECENT_PERIODS_LIMIT:])
        ]

        summaries.append(
            StateSummary(
                state=state_id,
                occurrences=len(state_segments),
                total_bars=int(np.sum(state_mask)),
                avg_return_pct=round(avg_ret, 3),
                volatility_pct=round(vol, 3),
                win_rate_pct=round(win_rate, 1),
                recent_periods=recent_periods,
            )
        )

    total_bars_all = len(candles)
    dominant_state_ratio_pct: Optional[float] = None
    if summaries and total_bars_all > 0:
        dom_summary = max(summaries, key=lambda s: s.total_bars)
        dominant_state_ratio_pct = round(
            (dom_summary.total_bars / total_bars_all) * 100.0, 1
        )
        if len(summaries) <= 1:
            warnings.append(
                "単一の状態（100%）に収束しておりレジーム分割できていません。期間や特徴量セットの変更をお試しください。"
            )
        elif dominant_state_ratio_pct >= DOMINANT_STATE_WARN_RATIO_PCT:
            warnings.append(
                f"単一の状態（State {dom_summary.state}）が全体の {dominant_state_ratio_pct:.1f}% を占めており分割の信頼度が低い可能性があります。特徴量セット（トレンド重視）や期間の変更も検討してください。"
            )

    return AnalyzeResponse(
        ticker=normalized_ticker,
        quote_currency=quote_currency,
        period=period,
        interval=interval,
        feature_set=feature_set,
        warnings=warnings,
        latest_price=latest_price,
        ma_24h=ma_24h,
        deviation_24h_pct=deviation_24h_pct,
        usdjpy_rate=usdjpy_rate,
        latest_price_jpy=latest_price_jpy,
        ma_24h_jpy=ma_24h_jpy,
        latest_bar_unconfirmed=latest_bar_unconfirmed,
        dominant_state_ratio_pct=dominant_state_ratio_pct,
        candles=candles,
        segments=segments,
        current_state=candles[-1].state,
        summaries=summaries,
    )


def _analyze_single_for_batch(
    normalized_ticker: str,
    period: PeriodType,
    interval: IntervalType,
    feature_set: FeatureSetType,
) -> BatchTickerResult:
    try:
        res = analyze_ticker(
            ticker=normalized_ticker,
            period=period,
            interval=interval,
            feature_set=feature_set,
        )
        current_seg = res.segments[-1]
        current_summary = next(
            (s for s in res.summaries if s.state == res.current_state),
            res.summaries[-1],
        )
        total_bars = len(res.candles)
        appearance_ratio = (
            round((current_summary.total_bars / total_bars) * 100.0, 1)
            if total_bars > 0
            else 0.0
        )
        weighted_vol = (
            round(
                sum(s.volatility_pct * s.total_bars for s in res.summaries) / total_bars,
                3,
            )
            if total_bars > 0
            else current_summary.volatility_pct
        )
        return BatchTickerResult(
            ticker=res.ticker,
            quote_currency=res.quote_currency,
            status="ok",
            latest_price=res.latest_price,
            ma_24h=res.ma_24h,
            deviation_24h_pct=res.deviation_24h_pct,
            latest_price_jpy=res.latest_price_jpy,
            ma_24h_jpy=res.ma_24h_jpy,
            latest_bar_unconfirmed=res.latest_bar_unconfirmed,
            dominant_state_ratio_pct=res.dominant_state_ratio_pct,
            total_bars=total_bars,
            total_states=len(res.summaries),
            current_state=res.current_state,
            current_segment_start=current_seg.start_time,
            current_segment_bars=current_seg.bars,
            avg_return_pct=current_summary.avg_return_pct,
            volatility_pct=current_summary.volatility_pct,
            weighted_volatility_pct=weighted_vol,
            win_rate_pct=current_summary.win_rate_pct,
            appearance_ratio_pct=appearance_ratio,
            warnings=res.warnings,
        )
    except AnalysisError as exc:
        return BatchTickerResult(
            ticker=normalized_ticker,
            status="error",
            error=str(exc),
        )
    except Exception as exc:  # pragma: no cover
        return BatchTickerResult(
            ticker=normalized_ticker,
            status="error",
            error=f"解析処理中にエラーが発生しました: {exc}",
        )


def analyze_tickers_batch(
    tickers: List[str],
    period: PeriodType,
    interval: IntervalType,
    feature_set: FeatureSetType,
) -> BatchAnalyzeResponse:
    """複数仮想通貨のレジームを一括解析する（入力順維持・重複除去・部分失敗許容）。"""
    normalized_unique: List[str] = list(
        dict.fromkeys(normalize_crypto_symbol(t) for t in tickers if t.strip())
    )

    has_usd = any(_extract_quote_currency(t) == "USD" for t in normalized_unique)
    usdjpy_rate = _get_usdjpy_rate() if has_usd else None

    if len(normalized_unique) <= 1:
        results = [
            _analyze_single_for_batch(t, period, interval, feature_set)
            for t in normalized_unique
        ]
    else:
        max_workers = min(4, len(normalized_unique))
        with ThreadPoolExecutor(max_workers=max_workers) as executor:
            results = list(
                executor.map(
                    lambda tk: _analyze_single_for_batch(
                        tk, period, interval, feature_set
                    ),
                    normalized_unique,
                )
            )

    return BatchAnalyzeResponse(
        period=period,
        interval=interval,
        feature_set=feature_set,
        usdjpy_rate=usdjpy_rate,
        results=results,
    )
