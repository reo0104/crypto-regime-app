import type {
  AnalyzeResponse,
  CandlePoint,
  IntervalType,
  SegmentInfo,
  StateSummary,
  TimeValue,
} from "@/types/analysis";

export interface RegimeColor {
  bg: string;
  volume: string;
  badgeBg: string;
  badgeBorder: string;
  dot: string;
  text: string;
}

/** 最低10色の固定カラーパレット（循環利用） */
export const REGIME_PALETTE: RegimeColor[] = [
  {
    bg: "rgba(245, 158, 11, 0.14)",
    volume: "rgba(245, 158, 11, 0.45)",
    badgeBg: "rgba(245, 158, 11, 0.18)",
    badgeBorder: "rgba(245, 158, 11, 0.5)",
    dot: "#f59e0b",
    text: "#fcd34d",
  },
  {
    bg: "rgba(56, 189, 248, 0.14)",
    volume: "rgba(56, 189, 248, 0.45)",
    badgeBg: "rgba(56, 189, 248, 0.18)",
    badgeBorder: "rgba(56, 189, 248, 0.5)",
    dot: "#38bdf8",
    text: "#7dd3fc",
  },
  {
    bg: "rgba(52, 211, 153, 0.14)",
    volume: "rgba(52, 211, 153, 0.45)",
    badgeBg: "rgba(52, 211, 153, 0.18)",
    badgeBorder: "rgba(52, 211, 153, 0.5)",
    dot: "#34d399",
    text: "#6ee7b7",
  },
  {
    bg: "rgba(192, 132, 252, 0.15)",
    volume: "rgba(192, 132, 252, 0.45)",
    badgeBg: "rgba(192, 132, 252, 0.18)",
    badgeBorder: "rgba(192, 132, 252, 0.5)",
    dot: "#c084fc",
    text: "#d8b4fe",
  },
  {
    bg: "rgba(244, 114, 182, 0.15)",
    volume: "rgba(244, 114, 182, 0.45)",
    badgeBg: "rgba(244, 114, 182, 0.18)",
    badgeBorder: "rgba(244, 114, 182, 0.5)",
    dot: "#f472b6",
    text: "#f9a8d4",
  },
  {
    bg: "rgba(251, 146, 60, 0.15)",
    volume: "rgba(251, 146, 60, 0.45)",
    badgeBg: "rgba(251, 146, 60, 0.18)",
    badgeBorder: "rgba(251, 146, 60, 0.5)",
    dot: "#fb923c",
    text: "#fdba74",
  },
  {
    bg: "rgba(248, 113, 113, 0.15)",
    volume: "rgba(248, 113, 113, 0.45)",
    badgeBg: "rgba(248, 113, 113, 0.18)",
    badgeBorder: "rgba(248, 113, 113, 0.5)",
    dot: "#f87171",
    text: "#fca5a5",
  },
  {
    bg: "rgba(45, 212, 191, 0.14)",
    volume: "rgba(45, 212, 191, 0.45)",
    badgeBg: "rgba(45, 212, 191, 0.18)",
    badgeBorder: "rgba(45, 212, 191, 0.5)",
    dot: "#2dd4bf",
    text: "#5eead4",
  },
  {
    bg: "rgba(129, 140, 248, 0.15)",
    volume: "rgba(129, 140, 248, 0.45)",
    badgeBg: "rgba(129, 140, 248, 0.18)",
    badgeBorder: "rgba(129, 140, 248, 0.5)",
    dot: "#818cf8",
    text: "#a5b4fc",
  },
  {
    bg: "rgba(163, 230, 53, 0.14)",
    volume: "rgba(163, 230, 53, 0.45)",
    badgeBg: "rgba(163, 230, 53, 0.18)",
    badgeBorder: "rgba(163, 230, 53, 0.5)",
    dot: "#a3e635",
    text: "#bef264",
  },
];

/**
 * 仮想通貨シンボルを Yahoo Finance 形式へ正規化する。
 * BTC -> BTC-USD / ETH/USDT, ETHUSDT -> ETH-USD / BTC/JPY -> BTC-JPY
 */
export function normalizeCryptoSymbol(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\//g, "-");
  if (!cleaned) return "";

  if (cleaned.includes("-")) {
    const [base, quote] = cleaned.split("-", 2);
    if (quote === "USDT" || quote === "USDC" || quote === "BUSD") {
      return `${base}-USD`;
    }
    return `${base}-${quote}`;
  }

  const suffixes: Array<[string, string]> = [
    ["USDT", "USD"],
    ["USDC", "USD"],
    ["BUSD", "USD"],
    ["USD", "USD"],
    ["JPY", "JPY"],
  ];
  for (const [suffix, mapped] of suffixes) {
    if (cleaned.endsWith(suffix) && cleaned.length > suffix.length + 1) {
      return `${cleaned.slice(0, -suffix.length)}-${mapped}`;
    }
  }

  return `${cleaned}-USD`;
}

/** カンマ・空白・改行区切りの複数シンボルをパース・正規化・重複除去 */
export function parseCryptoList(input: string): string[] {
  const tokens = input
    .split(/[\s,、，\n\r]+/)
    .map((t) => normalizeCryptoSymbol(t))
    .filter(Boolean);
  return Array.from(new Set(tokens));
}

export function formatCryptoPrice(val: number): string {
  if (val < 1) {
    return val.toLocaleString(undefined, {
      minimumFractionDigits: 4,
      maximumFractionDigits: 6,
    });
  }
  if (val < 100) {
    return val.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    });
  }
  return val.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function getCurrencyPrefix(currency?: string | null): string {
  const code = (currency ?? "USD").toUpperCase();
  if (code === "USD") return "$";
  if (code === "JPY") return "¥";
  if (code === "EUR") return "€";
  if (code === "GBP") return "£";
  return "";
}

export function formatCurrencyPrice(
  val: number,
  currency?: string | null
): string {
  const code = (currency ?? "USD").toUpperCase();
  if (code === "JPY") {
    const formatted =
      val < 100
        ? val.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : Math.round(val).toLocaleString();
    return `¥${formatted}`;
  }
  const prefix = getCurrencyPrefix(code);
  const body = formatCryptoPrice(val);
  return prefix ? `${prefix}${body}` : `${body} ${code}`;
}

export function formatJpyApprox(val: number): string {
  const formatted =
    val < 100
      ? val.toLocaleString(undefined, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : Math.round(val).toLocaleString();
  return `約¥${formatted}`;
}

export function getRegimeColor(stateId: number): RegimeColor {
  const index =
    ((stateId % REGIME_PALETTE.length) + REGIME_PALETTE.length) %
    REGIME_PALETTE.length;
  return REGIME_PALETTE[index];
}

export function getStateDisplayName(
  stateId: number,
  labels: Record<number, string>
): string {
  const custom = labels[stateId]?.trim();
  if (custom) {
    return `${custom} (State ${stateId})`;
  }
  return `State ${stateId}`;
}

/** 仮想通貨のボラティリティ水準に合わせた傾向要約 */
export function describeBatchRegime(
  avgReturnPct: number,
  volatilityPct: number,
  weightedVolPct: number,
  totalStates: number
): { label: string; trendRank: number } {
  let trendLabel = "横ばい";
  let trendRank = 2;
  if (avgReturnPct >= 0.15) {
    trendLabel = "上昇傾向";
    trendRank = 0;
  } else if (avgReturnPct > 0.04) {
    trendLabel = "緩やか上昇";
    trendRank = 1;
  } else if (avgReturnPct <= -0.15) {
    trendLabel = "下落傾向";
    trendRank = 4;
  } else if (avgReturnPct < -0.04) {
    trendLabel = "弱含み";
    trendRank = 3;
  }

  if (totalStates <= 1 || weightedVolPct <= 0) {
    return { label: trendLabel, trendRank };
  }

  if (volatilityPct >= weightedVolPct * 1.12) {
    return { label: `${trendLabel}・高ボラ`, trendRank };
  }
  if (volatilityPct <= weightedVolPct * 0.88) {
    return { label: `${trendLabel}・低ボラ`, trendRank };
  }
  return { label: trendLabel, trendRank };
}

export function describeStateRegime(
  summary: StateSummary,
  allSummaries: StateSummary[]
): string {
  const totalBars = allSummaries.reduce((acc, s) => acc + s.total_bars, 0);
  const weightedVol =
    totalBars > 0
      ? allSummaries.reduce((acc, s) => acc + s.volatility_pct * s.total_bars, 0) /
        totalBars
      : summary.volatility_pct;

  return describeBatchRegime(
    summary.avg_return_pct,
    summary.volatility_pct,
    weightedVol,
    allSummaries.length
  ).label;
}

export function formatTimeValue(
  time: TimeValue,
  interval: IntervalType
): string {
  if (interval === "1d" || typeof time === "string") {
    return String(time);
  }
  const jstMs = (Number(time) + 9 * 3600) * 1000;
  const d = new Date(jstMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min} JST`;
}

export function formatJstTimestamp(date: Date): string {
  const jst = new Date(date.getTime() + 9 * 3600 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const min = String(jst.getUTCMinutes()).padStart(2, "0");
  const sec = String(jst.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}/${mm}/${dd} ${hh}:${min}:${sec} JST`;
}

export function applyStateMergeMap(
  raw: AnalyzeResponse,
  mergeMap: Record<number, number>
): AnalyzeResponse {
  const resolveState = (s: number): number => {
    let curr = s;
    const visited = new Set<number>();
    while (curr in mergeMap && !visited.has(curr)) {
      visited.add(curr);
      curr = mergeMap[curr];
    }
    return curr;
  };

  if (Object.keys(mergeMap).length === 0) {
    return raw;
  }

  const candles: CandlePoint[] = raw.candles.map((c) => ({
    ...c,
    state: resolveState(c.state),
  }));

  const segments: SegmentInfo[] = [];
  if (candles.length > 0) {
    let startIdx = 0;
    for (let i = 1; i < candles.length; i++) {
      if (candles[i].state !== candles[startIdx].state) {
        segments.push({
          start_time: candles[startIdx].time,
          end_time: candles[i - 1].time,
          state: candles[startIdx].state,
          bars: i - startIdx,
        });
        startIdx = i;
      }
    }
    segments.push({
      start_time: candles[startIdx].time,
      end_time: candles[candles.length - 1].time,
      state: candles[startIdx].state,
      bars: candles.length - startIdx,
    });
  }

  const uniqueStates = Array.from(new Set(candles.map((c) => c.state))).sort(
    (a, b) => a - b
  );

  const barReturns: number[] = candles.map((c, idx) => {
    if (idx === 0) {
      return c.open > 0 ? ((c.close - c.open) / c.open) * 100 : 0;
    }
    const prev = candles[idx - 1].close;
    return prev > 0 ? ((c.close - prev) / prev) * 100 : 0;
  });

  const summaries: StateSummary[] = uniqueStates.map((stateId) => {
    const rets: number[] = [];
    for (let i = 0; i < candles.length; i++) {
      if (candles[i].state === stateId) {
        rets.push(barReturns[i]);
      }
    }

    const totalBars = rets.length;
    const avg =
      totalBars > 0 ? rets.reduce((acc, v) => acc + v, 0) / totalBars : 0;
    const variance =
      totalBars > 1
        ? rets.reduce((acc, v) => acc + (v - avg) ** 2, 0) / (totalBars - 1)
        : 0;
    const vol = Math.sqrt(variance);
    const wins = rets.filter((v) => v > 0).length;
    const winRate = totalBars > 0 ? (wins / totalBars) * 100 : 0;

    const stateSegments = segments.filter((seg) => seg.state === stateId);
    const recentPeriods = stateSegments
      .slice(-5)
      .reverse()
      .map(
        (seg) =>
          `${formatTimeValue(seg.start_time, raw.interval)} ~ ${formatTimeValue(
            seg.end_time,
            raw.interval
          )}`
      );

    return {
      state: stateId,
      occurrences: stateSegments.length,
      total_bars: totalBars,
      avg_return_pct: Number(avg.toFixed(3)),
      volatility_pct: Number(vol.toFixed(3)),
      win_rate_pct: Number(winRate.toFixed(1)),
      recent_periods: recentPeriods,
    };
  });

  return {
    ...raw,
    candles,
    segments,
    current_state:
      candles.length > 0 ? candles[candles.length - 1].state : raw.current_state,
    summaries,
  };
}
