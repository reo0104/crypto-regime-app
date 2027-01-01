"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Coins,
  HelpCircle,
  LineChart,
  ListChecks,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { BatchRegimePanel } from "@/components/BatchRegimePanel";
import { ControlBar, TIMEFRAME_PRESETS } from "@/components/ControlBar";
import { CurrentRegimeCard } from "@/components/CurrentRegimeCard";
import { HelpModal } from "@/components/HelpModal";
import { RegimeChart } from "@/components/RegimeChart";
import { RegimeSummaryTable } from "@/components/RegimeSummaryTable";
import { analyzeCrypto, analyzeCryptoBatch } from "@/lib/api";
import {
  applyStateMergeMap,
  formatJstTimestamp,
  normalizeCryptoSymbol,
  parseCryptoList,
} from "@/lib/regime";
import type {
  AnalyzeResponse,
  BatchAnalyzeResponse,
  FeatureSetType,
} from "@/types/analysis";

type AppMode = "single" | "batch";

const DEFAULT_BATCH_SYMBOLS =
  "BTC, ETH, SOL, XRP, ADA, SUI, XLM, DOGE, BNB";

function resolveTimeframeIdFromParams(
  periodParam: string | null,
  intervalParam: string | null
): string {
  const period = periodParam?.toLowerCase() ?? "";
  const interval = intervalParam?.toLowerCase() ?? "";
  if (interval === "4h") {
    return period === "1y" ? "4h-1y" : "4h-6mo";
  }
  if (period === "1mo") return "1h-1mo";
  if (interval === "1h" || period === "6mo") return "1h-6mo";
  if (period === "5y") return "1d-5y";
  if (period === "1y") return "1d-1y";
  return "1d-3y";
}

function CryptoDashboardContent() {
  const searchParams = useSearchParams();

  const [mode, setMode] = useState<AppMode>("single");

  const [timeframeId, setTimeframeId] = useState<string>("1d-3y");
  const [featureSet, setFeatureSet] = useState<FeatureSetType>("standard");

  const [ticker, setTicker] = useState<string>("BTC-USD");
  const [rawData, setRawData] = useState<AnalyzeResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [customLabels, setCustomLabels] = useState<Record<number, string>>({});
  const [mergeMap, setMergeMap] = useState<Record<number, number>>({});

  const [batchInput, setBatchInput] = useState<string>(DEFAULT_BATCH_SYMBOLS);
  const [batchData, setBatchData] = useState<BatchAnalyzeResponse | null>(null);
  const [batchLoading, setBatchLoading] = useState<boolean>(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [autoRefreshSec, setAutoRefreshSec] = useState<number>(0);
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  const initializedRef = useRef<boolean>(false);

  const singleAbortRef = useRef<AbortController | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);

  const runSingleAnalysis = useCallback(
    async (override?: {
      ticker?: string;
      timeframeId?: string;
      featureSet?: FeatureSetType;
    }) => {
      const rawInput = (override?.ticker ?? ticker).trim();
      const targetTicker = normalizeCryptoSymbol(rawInput);
      const targetTfId = override?.timeframeId ?? timeframeId;
      const targetFeature = override?.featureSet ?? featureSet;

      if (!targetTicker) {
        setError("仮想通貨シンボルを入力してください。");
        setRawData(null);
        setLastUpdatedAt(null);
        return;
      }

      if (targetTicker !== rawInput) {
        setTicker(targetTicker);
      }

      const tf =
        TIMEFRAME_PRESETS.find((t) => t.id === targetTfId) ??
        TIMEFRAME_PRESETS[0];

      singleAbortRef.current?.abort();
      const controller = new AbortController();
      singleAbortRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const result = await analyzeCrypto(
          {
            ticker: targetTicker,
            period: tf.period,
            interval: tf.interval,
            feature_set: targetFeature,
          },
          controller.signal
        );
        setRawData(result);
        setTicker(result.ticker);
        setLastUpdatedAt(formatJstTimestamp(new Date()));
        setCustomLabels({});
        setMergeMap({});
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setRawData(null);
        setLastUpdatedAt(null);
        setError(
          err instanceof Error
            ? err.message
            : "解析リクエストに失敗しました。"
        );
      } finally {
        setLoading(false);
      }
    },
    [ticker, timeframeId, featureSet]
  );

  const runBatchAnalysis = useCallback(
    async (override?: {
      symbolsInput?: string;
      timeframeId?: string;
      featureSet?: FeatureSetType;
    }) => {
      const targetInput = override?.symbolsInput ?? batchInput;
      const tickers = parseCryptoList(targetInput);
      const targetTfId = override?.timeframeId ?? timeframeId;
      const targetFeature = override?.featureSet ?? featureSet;

      if (tickers.length === 0) {
        setBatchError("仮想通貨シンボルを1つ以上入力してください。");
        setBatchData(null);
        return;
      }
      if (tickers.length > 10) {
        setBatchError(
          `一度に解析できる上限（10銘柄）を超えています（現在 ${tickers.length}銘柄）。`
        );
        return;
      }

      const tf =
        TIMEFRAME_PRESETS.find((t) => t.id === targetTfId) ??
        TIMEFRAME_PRESETS[0];

      batchAbortRef.current?.abort();
      const controller = new AbortController();
      batchAbortRef.current = controller;

      setBatchLoading(true);
      setBatchError(null);

      try {
        const result = await analyzeCryptoBatch(
          {
            tickers,
            period: tf.period,
            interval: tf.interval,
            feature_set: targetFeature,
          },
          controller.signal
        );
        setBatchData(result);
        setLastUpdatedAt(formatJstTimestamp(new Date()));
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setBatchData(null);
        setLastUpdatedAt(null);
        setBatchError(
          err instanceof Error
            ? err.message
            : "一括解析リクエストに失敗しました。"
        );
      } finally {
        setBatchLoading(false);
      }
    },
    [batchInput, timeframeId, featureSet]
  );

  useEffect(() => {
    const modeParam = searchParams.get("mode")?.toLowerCase();
    const symbolsParam = searchParams.get("symbols");
    const tickerParam = searchParams.get("ticker");
    const periodParam = searchParams.get("period");
    const intervalParam = searchParams.get("interval");
    const featuresParam =
      searchParams.get("features") ?? searchParams.get("feature_set");

    const initTfId = resolveTimeframeIdFromParams(periodParam, intervalParam);
    const initFeature: FeatureSetType =
      featuresParam?.toLowerCase() === "trend" ? "trend" : "standard";

    setTimeframeId(initTfId);
    setFeatureSet(initFeature);

    if (modeParam === "batch" || Boolean(symbolsParam)) {
      const initSymbols = symbolsParam?.trim() || DEFAULT_BATCH_SYMBOLS;
      setMode("batch");
      setBatchInput(initSymbols);
      void runBatchAnalysis({
        symbolsInput: initSymbols,
        timeframeId: initTfId,
        featureSet: initFeature,
      });
    } else {
      const initTicker = tickerParam?.trim()
        ? normalizeCryptoSymbol(tickerParam)
        : "BTC-USD";
      setMode("single");
      setTicker(initTicker);
      void runSingleAnalysis({
        ticker: initTicker,
        timeframeId: initTfId,
        featureSet: initFeature,
      });
    }
    initializedRef.current = true;

    return () => {
      singleAbortRef.current?.abort();
      batchAbortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 操作内容に合わせてアドレスバーのURLを自動同期
  useEffect(() => {
    if (!initializedRef.current || typeof window === "undefined") return;
    const tf =
      TIMEFRAME_PRESETS.find((t) => t.id === timeframeId) ??
      TIMEFRAME_PRESETS[0];
    const params = new URLSearchParams();
    if (mode === "batch") {
      params.set("mode", "batch");
      const parsed = parseCryptoList(batchInput);
      if (parsed.length > 0 && parsed.length <= 10) {
        params.set(
          "symbols",
          parsed.map((t) => t.replace(/-USD$/i, "")).join(",")
        );
      }
    } else {
      const norm = normalizeCryptoSymbol(ticker);
      if (norm) {
        params.set("ticker", norm.replace(/-USD$/i, ""));
      }
    }
    params.set("period", tf.period);
    params.set("interval", tf.interval);
    params.set("features", featureSet);
    const nextUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, "", nextUrl);
  }, [mode, ticker, batchInput, timeframeId, featureSet]);

  // 自動更新タイマー（OFF / 1分 / 5分）
  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const timer = window.setInterval(() => {
      if (mode === "single") {
        if (!loading) void runSingleAnalysis();
      } else {
        const parsed = parseCryptoList(batchInput);
        if (!batchLoading && parsed.length > 0 && parsed.length <= 10) {
          void runBatchAnalysis();
        }
      }
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(timer);
  }, [
    autoRefreshSec,
    mode,
    loading,
    batchLoading,
    batchInput,
    runSingleAnalysis,
    runBatchAnalysis,
  ]);

  const displayData = useMemo(() => {
    if (!rawData) return null;
    return applyStateMergeMap(rawData, mergeMap);
  }, [rawData, mergeMap]);

  const currentSummary = useMemo(() => {
    if (!displayData) return undefined;
    return displayData.summaries.find(
      (s) => s.state === displayData.current_state
    );
  }, [displayData]);

  const currentSegment = useMemo(() => {
    if (!displayData || displayData.segments.length === 0) return undefined;
    return displayData.segments[displayData.segments.length - 1];
  }, [displayData]);

  const handleSelectBatchRow = (selectedTicker: string) => {
    setMode("single");
    setTicker(selectedTicker);
    void runSingleAnalysis({
      ticker: selectedTicker,
      timeframeId,
      featureSet,
    });
  };

  const handleSwitchMode = (nextMode: AppMode) => {
    setMode(nextMode);
    if (nextMode === "single" && !rawData && !loading) {
      void runSingleAnalysis();
    } else if (nextMode === "batch" && !batchData && !batchLoading) {
      void runBatchAnalysis();
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400 ring-1 ring-amber-500/40">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-100">
              HUE 仮想通貨レジーム自動色分けチャート
            </h1>
            <p className="text-xs text-slate-400">
              24時間365日の暗号資産チャートを HUE (tshue) で自動セグメンテーション
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {mode === "single" && displayData && (
            <div className="text-xs font-mono text-slate-400">
              {displayData.ticker} / {displayData.interval} /{" "}
              {displayData.period} ({displayData.candles.length.toLocaleString()}{" "}
              bars)
            </div>
          )}
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-1 text-xs text-slate-200">
            <span
              className={`h-2 w-2 rounded-full ${
                autoRefreshSec > 0
                  ? "animate-pulse bg-emerald-400"
                  : "bg-slate-600"
              }`}
            />
            <label
              htmlFor="auto-refresh-select"
              className="text-[11px] text-slate-400"
            >
              自動更新:
            </label>
            <select
              id="auto-refresh-select"
              value={autoRefreshSec}
              onChange={(e) => setAutoRefreshSec(Number(e.target.value))}
              className="bg-transparent text-xs font-medium text-slate-100 focus:outline-none"
            >
              <option value={0} className="bg-slate-900">
                OFF
              </option>
              <option value={60} className="bg-slate-900">
                1分
              </option>
              <option value={300} className="bg-slate-900">
                5分
              </option>
            </select>
            <button
              type="button"
              title="今すぐ最新データに更新"
              disabled={mode === "single" ? loading : batchLoading}
              onClick={() => {
                if (mode === "single") {
                  void runSingleAnalysis();
                } else {
                  void runBatchAnalysis();
                }
              }}
              className="ml-0.5 rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-amber-300 disabled:opacity-40"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  (mode === "single" ? loading : batchLoading)
                    ? "animate-spin text-amber-400"
                    : ""
                }`}
              />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-amber-500/50 hover:bg-slate-800 hover:text-amber-300"
          >
            <HelpCircle className="h-4 w-4 text-amber-400" />
            <span>使い方</span>
          </button>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="表示モード切替"
        className="inline-flex w-full max-w-md rounded-xl border border-slate-800 bg-slate-900/90 p-1 shadow"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "single"}
          onClick={() => handleSwitchMode("single")}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            mode === "single"
              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <LineChart className="h-4 w-4" />
          単銘柄チャート
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "batch"}
          onClick={() => handleSwitchMode("batch")}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            mode === "batch"
              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <ListChecks className="h-4 w-4" />
          一括確認
        </button>
      </div>

      {mode === "single" && (
        <>
          <ControlBar
            ticker={ticker}
            displayedTicker={displayData?.ticker}
            timeframeId={timeframeId}
            featureSet={featureSet}
            loading={loading}
            onTickerChange={setTicker}
            onTimeframeChange={setTimeframeId}
            onFeatureSetChange={setFeatureSet}
            onAnalyze={runSingleAnalysis}
          />

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {displayData && displayData.warnings.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-0.5">
                {displayData.warnings.map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {loading && !displayData && (
            <div className="flex min-h-[420px] items-center justify-center gap-3 rounded-xl border border-slate-800 bg-slate-900/70 text-sm text-amber-300">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>相場レジームを解析中...</span>
            </div>
          )}

          {displayData && (
            <div className="relative flex flex-col gap-4">
              {loading && (
                <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-slate-950/60 backdrop-blur-[2px]">
                  <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/40 bg-slate-900/95 px-4 py-2.5 text-sm font-medium text-amber-300 shadow-xl">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>相場レジームを解析中...</span>
                  </div>
                </div>
              )}

              <CurrentRegimeCard
                ticker={displayData.ticker}
                quoteCurrency={displayData.quote_currency}
                interval={displayData.interval}
                currentState={displayData.current_state}
                currentSegment={currentSegment}
                summary={currentSummary}
                allSummaries={displayData.summaries}
                labels={customLabels}
                totalStates={displayData.summaries.length}
                latestPrice={displayData.latest_price}
                ma24h={displayData.ma_24h}
                deviation24hPct={displayData.deviation_24h_pct}
                usdjpyRate={displayData.usdjpy_rate}
                latestPriceJpy={displayData.latest_price_jpy}
                ma24hJpy={displayData.ma_24h_jpy}
                latestBarUnconfirmed={displayData.latest_bar_unconfirmed}
              />

              <RegimeChart
                ticker={displayData.ticker}
                quoteCurrency={displayData.quote_currency}
                interval={displayData.interval}
                candles={displayData.candles}
                segments={displayData.segments}
                summaries={displayData.summaries}
                labels={customLabels}
                latestBarUnconfirmed={displayData.latest_bar_unconfirmed}
              />

              <RegimeSummaryTable
                summaries={displayData.summaries}
                currentState={displayData.current_state}
                labels={customLabels}
                hasMerged={Object.keys(mergeMap).length > 0}
                onLabelChange={(stateId, label) =>
                  setCustomLabels((prev) => ({ ...prev, [stateId]: label }))
                }
                onMergeStates={(target, source) => {
                  if (target === source) return;
                  setMergeMap((prev) => ({ ...prev, [source]: target }));
                }}
                onResetMerge={() => setMergeMap({})}
              />
            </div>
          )}
        </>
      )}

      {mode === "batch" && (
        <BatchRegimePanel
          symbolsInput={batchInput}
          timeframeId={timeframeId}
          featureSet={featureSet}
          loading={batchLoading}
          error={batchError}
          data={batchData}
          onSymbolsInputChange={setBatchInput}
          onTimeframeChange={setTimeframeId}
          onFeatureSetChange={setFeatureSet}
          onRunBatch={runBatchAnalysis}
          onSelectTicker={handleSelectBatchRow}
        />
      )}

      <footer className="mt-auto flex flex-col gap-1 border-t border-slate-800/80 pt-3 text-[11px] text-slate-500 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            データ出典: Yahoo Finance (yfinance / 24時間市場) ※遅延がある場合があります
          </span>
          {lastUpdatedAt && (
            <span className="font-mono text-slate-400">
              最終取得: {lastUpdatedAt}
            </span>
          )}
        </div>
        <span>
          ※ 本ツールは統計的セグメンテーションによる可視化であり、投資助言・売買推奨ではありません。
        </span>
      </footer>

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex min-h-screen max-w-7xl items-center justify-center px-4 text-sm text-amber-300">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          読み込み中...
        </main>
      }
    >
      <CryptoDashboardContent />
    </Suspense>
  );
}
