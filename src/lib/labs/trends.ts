import { paperDate, paperReading } from "@/lib/papers/check";
import type { Paper, PaperTest } from "@/lib/papers/schema";
import { matcher, rangeKey, type Matcher } from "./match";
import { GROUPS, groupOf, type Group } from "./groups";
import { sameUnitKey } from "./units";

export { GROUPS, groupOf, type Group };

/**
 * The same test across one person's reports, oldest first, worked out on the
 * phone each time from the papers the family confirmed. Nothing is stored, so
 * old papers get trends too and the cloud backup is unchanged.
 *
 * What it never does: mix two people, use a paper the family has not checked
 * or one with no date, draw a reading that is not a plain number, put two
 * units on one line, or judge high/low itself (each reading keeps the high/low
 * worked out from the range printed on its own paper). Pure, so it is tested.
 */

/** Why a reading is listed but not drawn. */
export type NotDrawn = "notNumber" | "unclear" | "otherUnit";

export interface Reading {
  /** The paper it is on (the first one, if the same report was added twice). */
  paperId: string;
  paperIds: string[];
  /** YYYY-MM-DD, the paper's date. */
  date: string;
  /** As printed. */
  printedName: string;
  valueText: string;
  unit: string | null;
  range: string | null;
  /** High/low from the paper's own printed range or flag, as on the paper screen. */
  level: "high" | "low" | null;
  facility: string | null;
  /** The number to draw, or null when it is not drawn. */
  value: number | null;
  notDrawn: NotDrawn | null;
}

export interface TestSeries {
  key: string;
  how: "catalog" | "printed";
  /** English: the name printed on every reading if they all agree, else the catalog's name. */
  label: string;
  group: Group;
  /** The unit of the drawn readings, as printed on the newest of them. */
  unit: string | null;
  /** Drawn readings, oldest first. */
  points: Reading[];
  /** Every reading, oldest first, drawn or not. */
  readings: Reading[];
  /** The newest drawn reading compared with the one before; "same" only when exactly equal. */
  direction: "higher" | "lower" | "same" | null;
  /** The range every drawn reading printed, when they all printed the same one. */
  sharedRange: string | null;
  /** More than one printed name or lab: the list then says how each was printed. */
  mixedNames: boolean;
  mixedLabs: boolean;
}

export interface PersonTrends {
  series: TestSeries[];
  /** Readings that cannot be grouped safely (no unit or range to tell them apart, or the same test twice on one paper). */
  loose: Reading[];
  /** Papers not yet checked by the family, or with no date: left out. */
  leftOut: number;
}

/**
 * A plain number, or null: "7.8", "142", "1,20,000" (Indian grouping) and
 * "4,500". Anything else is not drawn: "<0.5", ">100", "7.8 H", "Positive".
 */
export function plainNumber(value: string): number | null {
  const v = value.trim();
  const grouped = /^\d{1,3}(?:,\d{2})*,\d{3}(?:\.\d+)?$|^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
  const s = grouped.test(v) ? v.replace(/,/g, "") : v;
  if (!/^\d+(?:\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const levelOf = (t: PaperTest) => t.outside ?? t.flag;

interface Row {
  key: string | null;
  how: "catalog" | "printed" | "none";
  label: string;
  category: string | null;
  reading: Reading;
  addedAt: number;
}

function sortReadings(a: { reading: Reading; addedAt: number }, b: { reading: Reading; addedAt: number }) {
  return a.reading.date.localeCompare(b.reading.date) || a.addedAt - b.addedAt;
}

export function buildTrends(papers: readonly Paper[], personId: string, m: Matcher = matcher()): PersonTrends {
  const mine = papers.filter((p) => p.personId === personId);
  const rows: Row[] = [];
  let leftOut = 0;

  for (const paper of mine) {
    const reading = paperReading(paper);
    if (!reading?.tests.length) continue;
    const date = paperDate(paper);
    // Only what the family checked, and only with a date to put it on.
    if (paper.status !== "confirmed" || !date) {
      leftOut++;
      continue;
    }
    const onPaper: Row[] = reading.tests.map((t) => {
      const id = m.identify(t.name, t.unit, t.range);
      const value = t.unclear ? null : plainNumber(t.value);
      return {
        key: id.key,
        how: id.how,
        label: id.label,
        category: id.category,
        addedAt: paper.addedAt,
        reading: {
          paperId: paper.id,
          paperIds: [paper.id],
          date,
          printedName: t.name,
          valueText: t.value,
          unit: t.unit,
          range: t.range,
          level: levelOf(t),
          facility: reading.facility,
          value,
          notDrawn: t.unclear ? "unclear" : value === null ? "notNumber" : null,
        },
      };
    });
    // The same test twice on one paper (fasting and after-food glucose both read as
    // "Glucose", or a % and a count with no unit): we cannot tell which is which.
    const count = new Map<string, number>();
    for (const r of onPaper) if (r.key) count.set(r.key, (count.get(r.key) ?? 0) + 1);
    for (const r of onPaper) rows.push(r.key && count.get(r.key)! > 1 ? { ...r, key: null, how: "none" } : r);
  }

  const loose = rows.filter((r) => !r.key).sort(sortReadings).map((r) => r.reading);
  const byKey = new Map<string, Row[]>();
  for (const r of rows) if (r.key) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);

  const series: TestSeries[] = [];
  for (const [key, group] of byKey) {
    group.sort(sortReadings);
    const first = group[0];

    // The same report added twice: one reading, both papers.
    const merged: Row[] = [];
    for (const r of group) {
      const twin = merged.find(
        (x) => x.reading.date === r.reading.date && x.reading.valueText.trim() === r.reading.valueText.trim() && sameUnitKey(x.reading.unit) === sameUnitKey(r.reading.unit),
      );
      if (twin) twin.reading = { ...twin.reading, paperIds: [...twin.reading.paperIds, r.reading.paperId] };
      else merged.push({ ...r, reading: { ...r.reading } });
    }
    const readings = merged.map((r) => r.reading);

    // One unit per line: the one most readings share, the newest on a tie.
    const drawable = readings.filter((r) => r.value !== null);
    const tally = new Map<string, number>();
    for (const r of drawable) tally.set(sameUnitKey(r.unit), (tally.get(sameUnitKey(r.unit)) ?? 0) + 1);
    let unitKey: string | null = null;
    for (const r of [...drawable].reverse()) {
      const k = sameUnitKey(r.unit);
      if (unitKey === null || tally.get(k)! > tally.get(unitKey)!) unitKey = k;
    }
    for (const r of readings) {
      if (r.value !== null && sameUnitKey(r.unit) !== unitKey) {
        r.value = null;
        r.notDrawn = "otherUnit";
      }
    }
    const points = readings.filter((r) => r.value !== null);

    const names = new Set(readings.map((r) => r.printedName.trim().toLowerCase()));
    const labs = new Set(readings.map((r) => r.facility?.trim().toLowerCase() ?? ""));
    const last = points.at(-1);
    const prev = points.at(-2);
    // "4.0-5.6" and "4.0 - 5.6" are the same printed range.
    const ranges = new Set(points.map((p) => rangeKey(p.range)));
    series.push({
      key,
      how: first.how === "catalog" ? "catalog" : "printed",
      label: names.size === 1 ? readings.at(-1)!.printedName : first.label,
      group: first.how === "catalog" ? groupOf(first.category) : "unmatched",
      unit: last?.unit ?? readings.at(-1)!.unit,
      points,
      readings,
      direction: last && prev ? (last.value! > prev.value! ? "higher" : last.value! < prev.value! ? "lower" : "same") : null,
      sharedRange: points.length > 0 && ranges.size === 1 && !ranges.has("") ? (last!.range as string) : null,
      mixedNames: names.size > 1,
      mixedLabs: labs.size > 1,
    });
  }

  series.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.label.localeCompare(b.label));
  return { series, loose, leftOut };
}

/** Tests with at least two drawn readings: the ones that are a trend. */
export const withTrend = (series: readonly TestSeries[]) => series.filter((s) => s.points.length >= 2);
