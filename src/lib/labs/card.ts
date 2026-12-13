import { nameCheck, paperReading } from "@/lib/papers/check";
import type { Paper } from "@/lib/papers/schema";
import type { TestSeries } from "./trends";

/**
 * Trend lines for the doctor card, in English: the doctor reads the numbers
 * and draws the conclusions. Each value keeps its own printed high/low and
 * its full date, so nothing is summarised away. Pure, so it is tested.
 */

/** Lines shown before "Show all", to keep the card to about one screen. */
export const CARD_TREND_LIMIT = 6;

export interface CardTrend {
  key: string;
  /** "HbA1c (%)" */
  title: string;
  /** "6.8 high (14 Mar 2026) → 7.3 high (20 Jun 2026) → 7.1 high (2 Sept 2026)" */
  line: string;
  /** "Glycosylated Haemoglobin, HbA1c" when the reports printed the name differently. */
  printedAs: string | null;
  /** Results of this test not on the line (another unit, or not a plain number). */
  notOnLine: number;
}

const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function cardDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return shortDate.format(new Date(y, m - 1, d));
}

/**
 * Tests with two or more results, most useful first: those whose newest result
 * the paper printed as high or low, then those with the most results.
 */
export function cardTrends(series: readonly TestSeries[]): CardTrend[] {
  const flagged = (s: TestSeries) => (s.points[s.points.length - 1]?.level ? 1 : 0);
  return series
    .filter((s) => s.points.length >= 2)
    .sort((a, b) => flagged(b) - flagged(a) || b.points.length - a.points.length || a.label.localeCompare(b.label))
    .map((s) => {
      const names = [...new Map(s.readings.map((r) => [r.printedName.trim().toLowerCase(), r.printedName.trim()])).values()];
      return {
        key: s.key,
        title: s.unit ? `${s.label} (${s.unit})` : s.label,
        line: s.points.map((p) => `${p.valueText}${p.level ? ` ${p.level}` : ""} (${cardDate(p.date)})`).join(" → "),
        printedAs: s.mixedNames ? names.join(", ") : null,
        notOnLine: s.readings.length - s.points.length,
      };
    });
}

/**
 * Older test reports the card can fold behind "Show all", because nothing on
 * them would be missed: every result is a point on a trend line above, and the
 * paper printed nothing else (no diagnosis, medicine or procedure, and no
 * other person's name). The newest test report and every other kind of paper
 * always stay. `papers` are the card's papers, newest first.
 */
export function foldablePapers(papers: readonly Paper[], series: readonly TestSeries[], personName: string | null): Set<string> {
  const onLines = new Map<string, number>();
  for (const s of series) {
    if (s.points.length < 2) continue;
    for (const p of s.points) for (const id of p.paperIds) onLines.set(id, (onLines.get(id) ?? 0) + 1);
  }
  const out = new Set<string>();
  let newestLabSeen = false;
  for (const paper of papers) {
    const r = paperReading(paper);
    if ((paper.kind ?? r?.kind) !== "lab" || !r) continue;
    if (!newestLabSeen) {
      newestLabSeen = true;
      continue;
    }
    const otherName = !!r.patientName && !!personName && nameCheck(r.patientName, personName) === "mismatch";
    const somethingElse = r.diagnoses.length > 0 || r.medicines.length > 0 || r.procedures.length > 0 || otherName;
    if (!somethingElse && r.tests.length > 0 && (onLines.get(paper.id) ?? 0) >= r.tests.length) out.add(paper.id);
  }
  return out;
}
