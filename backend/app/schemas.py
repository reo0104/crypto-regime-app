from typing import List, Literal, Optional, Union
from pydantic import BaseModel, Field, model_validator

PeriodType = Literal["1mo", "3mo", "6mo", "1y", "3y", "5y", "10y"]
IntervalType = Literal["1d", "4h", "1h"]
FeatureSetType = Literal["standard", "trend"]
TimeValue = Union[str, int]
MAX_BATCH_TICKERS = 10
INTRADAY_ALLOWED_PERIODS = ("1mo", "3mo", "6mo", "1y")


class AnalyzeRequest(BaseModel):
    ticker: str = Field(
        ...,
        min_length=1,
        max_length=32,
        description="仮想通貨シンボル (例: BTC, ETH, SOL, SUI, ADA, XLM, BTC-JPY)",
    )
    period: PeriodType = Field(default="3y", description="取得期間")
    interval: IntervalType = Field(default="1d", description="足種")
    feature_set: FeatureSetType = Field(default="standard", description="特徴量セット")

    @model_validator(mode="after")
    def validate_interval_period(self) -> "AnalyzeRequest":
        self.ticker = self.ticker.strip()
        if not self.ticker:
            raise ValueError("仮想通貨シンボルを入力してください。")
        if self.interval in ("1h", "4h") and self.period not in INTRADAY_ALLOWED_PERIODS:
            raise ValueError(
                f"{self.interval} 足の場合は期間を 1mo / 3mo / 6mo / 1y のいずれかに指定してください。"
            )
        return self


class CandlePoint(BaseModel):
    time: TimeValue
    open: float
    high: float
    low: float
    close: float
    volume: int
    state: int


class SegmentInfo(BaseModel):
    start_time: TimeValue
    end_time: TimeValue
    state: int
    bars: int


class StateSummary(BaseModel):
    state: int
    occurrences: int
    total_bars: int
    avg_return_pct: float
    volatility_pct: float
    win_rate_pct: float
    recent_periods: List[str]


class AnalyzeResponse(BaseModel):
    ticker: str
    quote_currency: str = "USD"
    period: PeriodType
    interval: IntervalType
    feature_set: FeatureSetType
    warnings: List[str]
    latest_price: Optional[float] = None
    ma_24h: Optional[float] = None
    deviation_24h_pct: Optional[float] = None
    usdjpy_rate: Optional[float] = None
    latest_price_jpy: Optional[float] = None
    ma_24h_jpy: Optional[float] = None
    latest_bar_unconfirmed: bool = False
    dominant_state_ratio_pct: Optional[float] = None
    candles: List[CandlePoint]
    segments: List[SegmentInfo]
    current_state: int
    summaries: List[StateSummary]


class BatchAnalyzeRequest(BaseModel):
    tickers: List[str] = Field(..., min_length=1, description="仮想通貨シンボルリスト（最大10銘柄）")
    period: PeriodType = Field(default="3y", description="取得期間")
    interval: IntervalType = Field(default="1d", description="足種")
    feature_set: FeatureSetType = Field(default="standard", description="特徴量セット")

    @model_validator(mode="after")
    def validate_batch(self) -> "BatchAnalyzeRequest":
        cleaned = [t.strip() for t in self.tickers if t and t.strip()]
        if not cleaned:
            raise ValueError("仮想通貨シンボルを1つ以上入力してください。")
        if len(cleaned) > MAX_BATCH_TICKERS:
            raise ValueError(
                f"一度に解析できる銘柄は最大{MAX_BATCH_TICKERS}銘柄までです（現在 {len(cleaned)} 銘柄）。"
            )
        if self.interval in ("1h", "4h") and self.period not in INTRADAY_ALLOWED_PERIODS:
            raise ValueError(
                f"{self.interval} 足の場合は期間を 1mo / 3mo / 6mo / 1y のいずれかに指定してください。"
            )
        self.tickers = cleaned
        return self


class BatchTickerResult(BaseModel):
    ticker: str
    quote_currency: Optional[str] = None
    status: Literal["ok", "error"]
    error: Optional[str] = None
    latest_price: Optional[float] = None
    ma_24h: Optional[float] = None
    deviation_24h_pct: Optional[float] = None
    latest_price_jpy: Optional[float] = None
    ma_24h_jpy: Optional[float] = None
    latest_bar_unconfirmed: Optional[bool] = None
    dominant_state_ratio_pct: Optional[float] = None
    total_bars: Optional[int] = None
    total_states: Optional[int] = None
    current_state: Optional[int] = None
    current_segment_start: Optional[TimeValue] = None
    current_segment_bars: Optional[int] = None
    avg_return_pct: Optional[float] = None
    volatility_pct: Optional[float] = None
    weighted_volatility_pct: Optional[float] = None
    win_rate_pct: Optional[float] = None
    appearance_ratio_pct: Optional[float] = None
    warnings: List[str] = Field(default_factory=list)


class BatchAnalyzeResponse(BaseModel):
    period: PeriodType
    interval: IntervalType
    feature_set: FeatureSetType
    usdjpy_rate: Optional[float] = None
    results: List[BatchTickerResult]
