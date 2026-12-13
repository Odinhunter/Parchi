import { isDoctorSaid, normalizeStrength } from "@/lib/plan";
import type { Visit } from "@/lib/types";

/**
 * Medicines saved in Parchi over the same time as a test's results, so the
 * family and the doctor can see what was going on when. Only what was said at
 * a saved visit, with its date:
 * - a course has an end only when its length was said;
 * - nothing is ever marked "stopped" (Parchi cannot know that);
 * - no medicine is linked to any test, and nothing says one changed another.
 * Pure, so it is tested.
 */

export interface SavedMedicine {
  key: string;
  name: string;
  strength: string | null;
  /** Start of the day it was said (the visit's date). */
  at: number;
  /** Days, only when the length was said. */
  days: number | null;
  /** Said by the doctor, or by the patient or family. */
  byDoctor: boolean;
  visitId: string;
  /** The same medicine and strength said again at later visits. */
  againAt: number[];
  /** The name was unclear and the family has not yet checked it against the paper. */
  toCheck: boolean;
}

const DAY = 24 * 60 * 60 * 1000;

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** "2026-03-14" as the start of that day, on this phone's clock. */
export function dayStart(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** Same medicine: same contents when known, else the same name. A new strength is a new entry. */
function identity(name: string, salt: string | null | undefined, strength: string | null): string {
  const what = (salt ?? name).toLowerCase().replace(/\s+/g, " ").trim();
  return `${what}|${strength ? normalizeStrength(strength).toLowerCase() : ""}`;
}

/**
 * Medicines from this person's visits between `from` and `to` (inclusive; null
 * for no end), oldest
 * first. A course said with a length that started earlier but was still running
 * on `from` is included too; one with no length said is not, since it cannot be
 * known whether it was still taken.
 */
export function savedMedicines(visits: readonly Visit[], personId: string, from: number, to: number | null = null): SavedMedicine[] {
  const lo = startOfDay(from);
  const hi = to === null ? Infinity : startOfDay(to) + DAY - 1;
  const out: SavedMedicine[] = [];
  const byKey = new Map<string, SavedMedicine>();
  const mine = visits.filter((v) => v.personId === personId).sort((a, b) => a.createdAt - b.createdAt);
  for (const v of mine) {
    const at = startOfDay(v.createdAt);
    if (at > hi) continue;
    for (const m of v.plan.medicines) {
      const runningOnFrom = m.days !== null && at < lo && at + m.days * DAY > lo;
      if (at < lo && !runningOnFrom) continue;
      const key = identity(m.name, m.salt, m.strength);
      const seen = byKey.get(key);
      if (seen) {
        if (!seen.againAt.includes(at) && seen.at !== at) seen.againAt.push(at);
        continue;
      }
      const entry: SavedMedicine = { key, name: m.name, strength: m.strength, at, days: m.days, byDoctor: isDoctorSaid(v.plan.speaker), visitId: v.id, againAt: [], toCheck: m.nameStatus === "unclear" && !m.checkedAt };
      byKey.set(key, entry);
      out.push(entry);
    }
  }
  return out;
}
