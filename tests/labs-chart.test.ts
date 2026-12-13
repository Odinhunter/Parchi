import { describe, expect, it } from "vitest";
import { CHART, layoutChart, MIN_TAP, niceTicks, parseRange } from "@/lib/labs/chart";
import type { Reading } from "@/lib/labs/trends";

const point = (date: string, value: number, level: Reading["level"] = null, range: string | null = null): Reading => ({
  paperId: `paper-${date}`,
  paperIds: [`paper-${date}`],
  date,
  printedName: "HbA1c",
  valueText: String(value),
  unit: "%",
  range,
  level,
  facility: null,
  value,
  notDrawn: null,
});

describe("parseRange", () => {
  it.each([
    ["4.0 - 5.6", { lo: 4, hi: 5.6 }],
    ["70-110", { lo: 70, hi: 110 }],
    ["< 100", { lo: null, hi: 100 }],
    ["> 40", { lo: 40, hi: null }],
    ["upto 5.0", { lo: null, hi: 5 }],
  ])("reads %s", (s, want) => expect(parseRange(s)).toEqual(want));

  it("reads a unit after the range", () => {
    expect(parseRange("70-110 mg/dl")).toEqual({ lo: 70, hi: 110 });
    expect(parseRange("< 100 mg/dL")).toEqual({ lo: null, hi: 100 });
  });

  it.each(["Normal: < 5.7; Prediabetes: 5.7 - 6.4; Diabetes: >= 6.5", "M: 13-17 F: 12-15", "Desirable < 200; Borderline 200-239", "Adult 0.6-1.2, Child 0.3-0.7"])(
    "draws no band for a range with more than one part: %s",
    (s) => expect(parseRange(s)).toBeNull(),
  );

  it("reads nothing it cannot be sure of", () => {
    expect(parseRange("see note")).toBeNull();
    expect(parseRange("10 - 2")).toBeNull();
    expect(parseRange(null)).toBeNull();
  });
});

describe("layoutChart", () => {
  const series = {
    points: [point("2026-03-14", 6.8, "high"), point("2026-06-20", 7.3, "high"), point("2026-09-02", 7.1, "high")],
    sharedRange: "4.0 - 5.6",
  };
  const layout = layoutChart(series);

  it("puts the readings left to right in date order, spaced by real time", () => {
    const xs = layout.points.map((p) => p.x);
    expect(xs[0]).toBeLessThan(xs[1]);
    expect(xs[1]).toBeLessThan(xs[2]);
    // Mar to Jun is longer than Jun to Sep.
    expect(xs[1] - xs[0]).toBeGreaterThan(xs[2] - xs[1]);
  });

  it("draws the printed range as a band, and the value axis takes it in", () => {
    expect(layout.band).not.toBeNull();
    const top = CHART.top;
    const bottom = CHART.height - CHART.bottom;
    expect(layout.band!.yTop).toBeGreaterThan(top);
    expect(layout.band!.yBottom).toBeLessThan(bottom);
    // Higher values sit higher: 7.3 above 6.8, and all of them above the band.
    expect(layout.points[1].y).toBeLessThan(layout.points[0].y);
    for (const p of layout.points) expect(p.y).toBeLessThan(layout.band!.yTop);
  });

  it("draws no band without a shared printed range", () => {
    expect(layoutChart({ ...series, sharedRange: null }).band).toBeNull();
  });

  it("does not make a small change look like a cliff", () => {
    const flat = layoutChart({ points: [point("2026-01-01", 7.1), point("2026-02-01", 7.3)], sharedRange: null });
    const plot = CHART.height - CHART.top - CHART.bottom;
    expect(Math.abs(flat.points[0].y - flat.points[1].y)).toBeLessThan(plot * 0.7);
  });

  it("gives every point a tap column at least 56 wide, inside the chart", () => {
    const crowded = layoutChart({ points: [point("2026-01-01", 1), point("2026-01-02", 2), point("2026-12-01", 3)], sharedRange: null });
    for (const p of crowded.points) {
      expect(p.tapTo - p.tapFrom).toBeGreaterThanOrEqual(Math.min(MIN_TAP, CHART.width));
      expect(p.tapFrom).toBeGreaterThanOrEqual(0);
      expect(p.tapTo).toBeLessThanOrEqual(CHART.width);
    }
  });

  it("keeps the last tap column 56 wide when it is squeezed at the right edge", () => {
    const right = layoutChart({ points: [point("2026-01-01", 1), point("2026-12-01", 2), point("2026-12-02", 3)], sharedRange: null });
    for (const p of right.points) {
      expect(p.tapTo - p.tapFrom).toBeGreaterThanOrEqual(MIN_TAP);
      expect(p.tapTo).toBeLessThanOrEqual(CHART.width);
    }
  });

  it("keeps date labels apart and always shows the newest date", () => {
    const crowded = layoutChart({ points: [point("2026-01-01", 1), point("2026-01-05", 2), point("2026-01-09", 3)], sharedRange: null });
    expect(crowded.dates.at(-1)!.date).toBe("2026-01-09");
    for (let i = 1; i < crowded.dates.length; i++) expect(crowded.dates[i].x - crowded.dates[i - 1].x).toBeGreaterThanOrEqual(64);
  });

  it("never draws a negative axis for values that cannot be negative", () => {
    const low = layoutChart({ points: [point("2026-01-01", 0.1), point("2026-02-01", 0.3)], sharedRange: null });
    expect(low.ticks.every((t) => Number(t.label) >= 0)).toBe(true);
  });
});

describe("niceTicks", () => {
  it("picks round values", () => {
    expect(niceTicks(3.9, 8)).toEqual([4, 6, 8]);
    expect(niceTicks(0.5, 0.62)).toEqual([0.5, 0.55, 0.6]);
    expect(niceTicks(10.9, 12.6)).toEqual([11, 12]);
  });
});
