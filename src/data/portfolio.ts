/**
 * Deterministic mock-market data engine.
 *
 * Every series is a seeded geometric random walk generated **backwards** from
 * today's close, so the last point of every chart equals the quote shown in
 * the holdings table, and every reload renders the exact same "market".
 */

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;
const NOW_TS = Date.UTC(2026, 10, 30);
const HISTORY_DAYS = 253; // roughly one trading year of closes

export type RangeKey = '1M' | '3M' | '6M' | '1Y';

export interface PricePoint {
  label: string;
  value: number;
}

export interface Holding {
  ticker: string;
  name: string;
  sector: string;
  shares: number;
  avgCost: number;
  price: number;
  dayChangePct: number;
  dayPL: number;
  beta: number;
  peRatio: number;
  divYield: number;
  value: number;
  cost: number;
  pl: number;
  plPct: number;
  weight: number;
  history: number[];
}

export interface SectorSlice {
  sector: string;
  value: number;
  pct: number;
}

export interface RangeMetrics {
  startValue: number;
  pl: number;
  plPct: number;
  points: PricePoint[];
}

export interface NewsItem {
  time: string;
  source: string;
  headline: string;
  tone: 'up' | 'down' | 'flat';
  ticker: string;
}

export interface Portfolio {
  holdings: Holding[];
  cash: number;
  invested: number;
  totalValue: number;
  totalCost: number;
  dayPL: number;
  dayPLPct: number;
  totalPL: number;
  totalPLPct: number;
  best: Holding;
  worst: Holding;
  series: number[]; // full daily account-value series, last = totalValue
  history: PricePoint[]; // thinned 1Y labels for the hero chart
  benchmark: number[];
  ranges: Record<RangeKey, RangeMetrics>;
  maxDrawdownPct: number;
  volatilityPct: number;
  beta: number;
  sectors: SectorSlice[];
  news: NewsItem[];
}

/** Seeded geometric walk *backwards* from today's close. */
/** Daily market-factor shocks (one year) shared by every holding. */
function marketShocks(seed: number): number[] {
  const rng = mulberry32(seed);
  const marketVol = 0.145 / Math.sqrt(252);
  const out: number[] = [];
  for (let i = 0; i < HISTORY_DAYS; i++) {
    const u = (rng() + rng() + rng() - 1.5) / Math.sqrt(0.75);
    out.push(Math.max(-3, Math.min(3, u)) * marketVol);
  }
  return out;
}

/**
 * One stock's year of closes, walked *backwards* from today's price so the
 * series ends exactly on the quote. Daily return = beta × market shock +
 * idiosyncratic shock + drift. Idio vol is scaled so total vol ≈ `annualVol`.
 */
function walkBack(
  price: number,
  annualVol: number,
  annualDrift: number,
  beta: number,
  market: number[],
  seed: number,
): number[] {
  const rng = mulberry32(seed);
  const marketVol = 0.145;
  const idioVol = Math.sqrt(Math.max(0, annualVol ** 2 - beta ** 2 * marketVol ** 2)) / Math.sqrt(252);
  const dailyDrift = annualDrift / 252;
  const reversed: number[] = [price];
  let p = price;
  for (let i = 1; i < HISTORY_DAYS; i++) {
    const u = (rng() + rng() + rng() - 1.5) / Math.sqrt(0.75);
    const idio = Math.max(-3, Math.min(3, u)) * idioVol;
    const shock = beta * market[i] + idio;
    const prev = p / Math.exp(shock + dailyDrift);
    reversed.push(prev);
    p = prev;
  }
  return reversed.reverse(); // chronological, length HISTORY_DAYS
}

const fmtDate = (offsetDaysBack: number) =>
  new Date(NOW_TS - offsetDaysBack * DAY).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });

/** Thin to ~6 evenly spaced labels, always keeping the last point. */
function thinLabels(series: number[], stride: number): PricePoint[] {
  const out: PricePoint[] = [];
  const keep = Math.max(1, Math.floor(series.length / stride));
  for (let i = 0; i < series.length; i += keep) {
    out.push({ label: fmtDate(series.length - 1 - i), value: series[i] });
  }
  const last = series.length - 1;
  if (out.length === 0 || out[out.length - 1].value !== series[last]) {
    out.push({ label: fmtDate(0), value: series[last] });
  }
  return out;
}

/** Slice the year of closes down to a range and measure it. */
function rangeOf(series: number[], days: number): RangeMetrics {
  const pts = series.slice(-days);
  const startValue = pts[0];
  const endValue = pts[pts.length - 1];
  const pl = endValue - startValue;
  return {
    startValue,
    pl,
    plPct: pl / startValue,
    points: thinLabels(pts, 6),
  };
}

export function buildPortfolio(): Portfolio {
  const SEED = 20261130;
  const MARKET = marketShocks(SEED + 770_077);

  // [ticker, name, sector, shares, avgCost, price, dayChange%, annualVol, beta, pe, divYield%]
  const specs: Array<{
    t: string; n: string; s: string; q: number; c: number; p: number;
    d: number; v: number; b: number; pe: number; dy: number;
  }> = [
    { t: 'NVDA',  n: 'NVIDIA Corp',        s: 'Semiconductors', q: 124, c:  62.40, p: 214.15, d:  4.20, v: 0.46, b: 1.74, pe: 52.3, dy: 0.03 },
    { t: 'AAPL',  n: 'Apple Inc',          s: 'Consumer Tech',  q:  85, c: 158.20, p: 232.88, d:  0.84, v: 0.25, b: 1.21, pe: 34.6, dy: 0.45 },
    { t: 'MSFT',  n: 'Microsoft Corp',     s: 'Software',       q:  58, c: 372.10, p: 491.27, d:  1.12, v: 0.24, b: 0.92, pe: 36.1, dy: 0.72 },
    { t: 'AMZN',  n: 'Amazon.com Inc',     s: 'E-Commerce',     q:  72, c: 143.75, p: 228.74, d: -0.42, v: 0.33, b: 1.15, pe: 42.8, dy: 0.00 },
    { t: 'TSLA',  n: 'Tesla Inc',          s: 'Auto & EV',      q:  64, c: 241.30, p: 356.20, d: -1.86, v: 0.58, b: 2.31, pe: 71.4, dy: 0.00 },
    { t: 'GOOGL', n: 'Alphabet Inc',       s: 'Internet',       q:  46, c: 141.95, p: 179.22, d:  1.53, v: 0.28, b: 1.04, pe: 24.7, dy: 0.45 },
    { t: 'META',  n: 'Meta Platforms',     s: 'Social',         q:  38, c: 444.60, p: 614.09, d:  2.26, v: 0.34, b: 1.22, pe: 27.9, dy: 0.35 },
    { t: 'JPM',   n: 'JPMorgan Chase',     s: 'Financials',      q:  90, c: 158.80, p: 243.16, d: -0.28, v: 0.22, b: 1.07, pe: 13.7, dy: 2.04 },
    { t: 'AVGO',  n: 'Broadcom Inc',       s: 'Semiconductors', q:  42, c: 168.40, p: 221.55, d:  3.10, v: 0.38, b: 1.19, pe: 40.2, dy: 0.94 },
    { t: 'LLY',   n: 'Eli Lilly & Co',     s: 'Healthcare',     q:  26, c: 682.00, p: 819.40, d:  0.95, v: 0.27, b: 0.58, pe: 71.2, dy: 0.66 },
    { t: 'XOM',   n: 'Exxon Mobil',        s: 'Energy',         q: 110, c: 104.25, p: 117.98, d: -0.73, v: 0.21, b: 0.84, pe: 12.9, dy: 3.31 },
    { t: 'V',     n: 'Visa Inc',           s: 'Payments',       q:  34, c: 274.30, p: 328.11, d:  0.31, v: 0.20, b: 0.95, pe: 31.8, dy: 0.72 },
  ];

  const holdings: Holding[] = specs.map((sp, i) => {
    const history = walkBack(sp.p, sp.v, 0.21, sp.b, MARKET, SEED + i * 977);
    const value = sp.q * sp.p;
    const cost = sp.q * sp.c;
    const pl = value - cost;
    // dayChangePct arrives in percentage points (e.g. 4.2 = +4.2%); store as fraction.
    const dayChange = sp.d / 100;
    return {
      ticker: sp.t, name: sp.n, sector: sp.s,
      shares: sp.q, avgCost: sp.c, price: sp.p,
      dayChangePct: dayChange,
      dayPL: dayChange * value,
      beta: sp.b, peRatio: sp.pe, divYield: sp.dy,
      value, cost, pl,
      plPct: pl / cost,
      weight: 0,
      history,
    };
  });

  const invested = holdings.reduce((a, h) => a + h.value, 0);
  const cash = 18_420.50;
  const totalValue = invested + cash;
  const totalCost = holdings.reduce((a, h) => a + h.cost, 0) + 5_000;
  const dayPL = holdings.reduce((a, h) => a + h.dayPL, 0);
  const dayPLPct = dayPL / (invested - dayPL);
  const totalPL = totalValue - totalCost;
  const totalPLPct = totalPL / totalCost;

  // Account-value series: total market value of all positions each day + cash.
  // Weighted-average *price* blends would be a price index, not account value —
  // so share counts stay fixed and we sum shares × close every day.
  const blended = new Array<number>(HISTORY_DAYS).fill(0);
  for (const h of holdings) {
    for (let d = 0; d < HISTORY_DAYS; d++) {
      // The walk ends exactly on today's close — but rescale very slightly so
      // the historical value chain ends precisely on the quoted value.
      const scale = h.value / (h.shares * h.history[HISTORY_DAYS - 1]);
      blended[d] += h.shares * h.history[d] * scale;
    }
  }
  const series = blended.map((v) => v + cash);
  // today's close is the quoted price by construction, so this is a no-op guard:
  series[series.length - 1] = invested + cash;

  // Benchmark: S&P-style index — market factor + its own residual, drifting up.
  const benchRaw = walkBack(6_010.72, 0.145, 0.14, 1, MARKET, SEED + 123_456);
  const scale = series[0] / benchRaw[0];
  const benchmark = benchRaw.map((v) => v * scale);

  // Risk metrics from the account series.
  let peak = series[0];
  let maxDD = 0;
  for (const v of series) {
    if (v > peak) peak = v;
    const dd = (peak - v) / peak;
    if (dd > maxDD) maxDD = dd;
  }
  const rets: number[] = [];
  for (let d = 1; d < series.length; d++) rets.push(Math.log(series[d] / series[d - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
  const volatilityPct = Math.sqrt(variance) * Math.sqrt(252) * 100;
  const beta = holdings.reduce((a, h) => a + h.beta * (h.value / invested), 0);

  // Sector allocation.
  const sectorMap = new Map<string, number>();
  for (const h of holdings) sectorMap.set(h.sector, (sectorMap.get(h.sector) ?? 0) + h.value);
  const sectors = [...sectorMap.entries()]
    .map(([sector, value]) => ({ sector, value, pct: value / invested }))
    .sort((a, b) => b.value - a.value);

  holdings.forEach((h) => { h.weight = h.value / totalValue; });

  const byPL = [...holdings].sort((a, b) => b.plPct - a.plPct);

  const news: NewsItem[] = [
    { time: '09:41', source: 'Reuters',    headline: 'NVIDIA lifts data-center guidance as Blackwell shipments outpace supply', tone: 'up',   ticker: 'NVDA' },
    { time: '10:12', source: 'Bloomberg',  headline: 'Broadcom closes at record high on custom AI-chip demand from hyperscalers', tone: 'up', ticker: 'AVGO' },
    { time: '10:55', source: 'CNBC',      headline: 'Tesla slips after EU regulators open inquiry into FSD software update', tone: 'down', ticker: 'TSLA' },
    { time: '11:20', source: 'WSJ',       headline: 'Amazon logs record Cyber Monday pre-orders, cloud margins hold steady', tone: 'up',   ticker: 'AMZN' },
    { time: '13:04', source: 'Reuters',   headline: 'Oil steadies near $71 as OPEC+ lines up output increase for January', tone: 'flat', ticker: 'XOM' },
    { time: '14:37', source: 'MarketWatch', headline: 'Eli Lilly tops weekly prescriptions in obesity class as Zepbound supply improves', tone: 'up', ticker: 'LLY' },
    { time: '15:02', source: 'Bloomberg', headline: 'Treasury yields ease ahead of December FOMC; financials trim Tuesday gains', tone: 'down', ticker: 'JPM' },
  ];

  return {
    holdings, cash, invested, totalValue, totalCost,
    dayPL, dayPLPct, totalPL, totalPLPct,
    best: byPL[0], worst: byPL[byPL.length - 1],
    series,
    history: thinLabels(series, 6),
    benchmark,
    ranges: {
      '1M': rangeOf(series, 31),
      '3M': rangeOf(series, 92),
      '6M': rangeOf(series, 183),
      '1Y': rangeOf(series, HISTORY_DAYS),
    },
    maxDrawdownPct: maxDD * 100,
    volatilityPct,
    beta,
    sectors,
    news,
  };
}

export const portfolio = buildPortfolio();

/* ============ formatters ============ */

export const fmtUsd = (v: number, signed = false) => {
  const sign = v < 0 ? '-' : signed ? '+' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
};

export const fmtUsd2 = (v: number, signed = false) => {
  const sign = v < 0 ? '-' : signed ? '+' : '';
  return `${sign}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** Formats a fraction (0.0243) as a percentage ("+2.43%"). */
export const fmtPct = (v: number, signed = true) => {
  const pts = v * 100;
  const sign = pts < 0 ? '-' : signed ? '+' : '';
  return `${sign}${Math.abs(pts).toFixed(2)}%`;
};

export const fmtPrice = (v: number) =>
  `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const fmtCompact = (v: number) =>
  Intl.NumberFormat('en-US', { notation: 'compact' }).format(v);

export const fmtCompactUsd = (v: number) => {
  const sign = v < 0 ? '-' : '';
  return `${sign}$${Intl.NumberFormat('en-US', { notation: 'compact' }).format(Math.abs(v))}`;
};