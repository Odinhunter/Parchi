import type { TestSeries } from "./trends";

/**
 * Where everything sits on a trend chart, worked out in plain numbers so it is
 * tested without a browser. The chart only repeats the results list; it never
 * adds a judgement:
 * - no fitted line, no forecast: only the readings, joined in date order;
 * - a band only for a range every reading printed, so the band is the paper's;
 * - the value axis always takes in that range or generous padding, so a
 *   small change (7.1 to 7.3) does not look like a cliff.
 */

export const CHART = { width: 350, height: 210, left: 44, right: 14, top: 26, bottom: 34 } as const;
/** Space inside the plot so the first and last points, their values and dates stay clear of the edges. */
const INSET = 30;
/** The smallest tap column, in chart units (the chart is drawn about 1:1 on a phone). */
export const MIN_TAP = 56;

export interface ChartPoint {
  paperId: string;
  x: number;
  y: number;
  label: string;
  level: "high" | "low" | null;
  date: string;
  /** The tap column around this point, from left to right edge. */
  tapFrom: number;
  tapTo: number;
}

export interface ChartLayout {
  points: ChartPoint[];
  /** The printed range every reading shares, as a band (top is the higher value). */
  band: { yTop: number; yBottom: number } | null;
  /** Value axis labels. */
  ticks: Array<{ y: number; label: string }>;
  /** Date labels under the axis. */
  dates: Array<{ x: number; date: string }>;
}

/**
 * "4.0 - 5.6" -> {4, 5.6}; "< 100" -> {null, 100}; "> 40" -> {40, null}. Only
 * when the whole range is one simple range (a unit after it is fine): anything
 * with more parts ("M: 13-17 F: 12-15", "Normal < 5.7; Prediabetes 5.7 - 6.4")
 * gets no band, because picking one part would draw the wrong one.
 */
export function parseRange(range: string | null): { lo: number | null; hi: number | null } | null {
  if (!range) return null;
  const r = range.toLowerCase().replace(/,(?=\d{3}\b)/g, "").trim();
  const n = "(-?\\d+(?:\\.\\d+)?)";
  const unit = "[a-zµμ%/ ]*";
  let m = r.match(new RegExp(`^${n}\\s*(?:-|–|—|to)\\s*${n}\\s*${unit}$`));
  if (m) return Number(m[1]) <= Number(m[2]) ? { lo: Number(m[1]), hi: Number(m[2]) } : null;
  m = r.match(new RegExp(`^(?:<|≤|<=|upto|up to|less than|below)\\s*${n}\\s*${unit}$`));
  if (m) return { lo: null, hi: Number(m[1]) };
  m = r.match(new RegExp(`^(?:>|≥|>=|more than|above)\\s*${n}\\s*${unit}$`));
  if (m) return { lo: Number(m[1]), hi: null };
  return null;
}

const dayMs = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Round axis values (1, 2, 2.5 or 5 times a power of ten), about three of them. */
export function niceTicks(min: number, max: number): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const rough = span / 3;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= rough) ?? 10 * mag;
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9) + (step / mag === 2.5 ? 1 : 0));
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(decimals)));
  return out;
}

export function layoutChart(series: Pick<TestSeries, "points" | "sharedRange">): ChartLayout {
  const { width, height, left, right, top, bottom } = CHART;
  const pts = series.points.filter((p) => p.value !== null);
  const values = pts.map((p) => p.value as number);
  const shared = parseRange(series.sharedRange);

  // Value axis: the readings, plus the shared printed range, plus padding.
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (shared?.lo !== null && shared?.lo !== undefined) lo = Math.min(lo, shared.lo);
  if (shared?.hi !== null && shared?.hi !== undefined) hi = Math.max(hi, shared.hi);
  const span = hi - lo;
  const pad = span > 0 ? span * 0.25 : Math.max(Math.abs(hi) * 0.2, 1);
  let yMin = lo - pad;
  const yMax = hi + pad;
  // Nothing printed here is below zero: do not draw a negative axis.
  if (yMin < 0 && lo >= 0) yMin = 0;
  const plotH = height - top - bottom;
  const y = (v: number) => top + plotH * (1 - (v - yMin) / (yMax - yMin));

  // Time axis: real spacing between dates; one date alone sits in the middle.
  const t0 = dayMs(pts[0]?.date ?? "2000-01-01");
  const t1 = dayMs(pts[pts.length - 1]?.date ?? "2000-01-01");
  const x0 = left + INSET;
  const plotW = width - right - INSET - x0;
  const x = (iso: string) => (t1 === t0 ? x0 + plotW / 2 : x0 + (plotW * (dayMs(iso) - t0)) / (t1 - t0));

  const xs = pts.map((p) => x(p.date));
  const points: ChartPoint[] = pts.map((p, i) => {
    // Each point's tap column reaches halfway to its neighbours, and at least MIN_TAP wide.
    const from = i === 0 ? 0 : (xs[i - 1] + xs[i]) / 2;
    const to = i === pts.length - 1 ? width : (xs[i] + xs[i + 1]) / 2;
    // Widen a narrow column evenly, then shift it back inside the chart at either edge.
    const widen = Math.max(0, (MIN_TAP - (to - from)) / 2);
    let tapFrom = from - widen;
    let tapTo = to + widen;
    if (tapFrom < 0) [tapFrom, tapTo] = [0, tapTo - tapFrom];
    if (tapTo > width) [tapFrom, tapTo] = [Math.max(0, tapFrom - (tapTo - width)), width];
    return {
      paperId: p.paperId,
      x: xs[i],
      y: y(p.value as number),
      label: p.valueText,
      level: p.level,
      date: p.date,
      tapFrom,
      tapTo,
    };
  });

  const band = shared
    ? { yTop: y(shared.hi ?? yMax), yBottom: y(shared.lo ?? yMin) }
    : null;

  const ticks = niceTicks(yMin, yMax).map((v) => ({ y: y(v), label: String(v) }));

  // Date labels: every point when there is room, else the first and the last.
  const dates: ChartLayout["dates"] = [];
  const minGap = 64;
  for (const p of points) {
    const last = dates[dates.length - 1];
    if (!last || p.x - last.x >= minGap) dates.push({ x: p.x, date: p.date });
  }
  const end = points[points.length - 1];
  if (end && dates[dates.length - 1]?.date !== end.date) {
    if (end.x - dates[dates.length - 1].x < minGap && dates.length > 1) dates.pop();
    dates.push({ x: end.x, date: end.date });
  }

  return { points, band, ticks, dates };
}
