import { t } from "@/i18n";
import type { LanguageCode } from "./languages";
import type { Plan } from "./plan";

function safeFormat(lang: LanguageCode, options: Intl.DateTimeFormatOptions, ms: number): string {
  try {
    return new Intl.DateTimeFormat(lang, options).format(ms);
  } catch {
    return new Intl.DateTimeFormat("en-IN", options).format(ms);
  }
}

export const formatDate = (ms: number, lang: LanguageCode) =>
  safeFormat(lang, { day: "numeric", month: "long", year: "numeric" }, ms);

/** A short day for screen headings: "Sat, 12 Dec". */
export const formatDay = (ms: number, lang: LanguageCode) =>
  safeFormat(lang, { weekday: "short", day: "numeric", month: "short" }, ms);

/**
 * A clock time. English keeps "8:30 am"; every other language says the part of
 * the day in its own words instead of an English AM/PM ("सुबह 8:30", "रात 8:30"),
 * which is how the times are said aloud.
 */
export function formatTime(ms: number, lang: LanguageCode): string {
  const options: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit", hour12: true };
  // A time never breaks across lines ("8:30" on one line, "pm" on the next).
  if (lang === "en-IN") return safeFormat(lang, options, ms).replace(/\s/g, "\u00a0");
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat(lang, options).formatToParts(ms);
  } catch {
    parts = new Intl.DateTimeFormat("en-IN", options).formatToParts(ms);
  }
  const clock = parts
    .filter((p) => p.type !== "dayPeriod")
    .map((p) => p.value)
    .join("")
    .trim();
  const h = new Date(ms).getHours();
  const part = h < 4 ? "night" : h < 12 ? "morning" : h < 16 ? "afternoon" : h < 20 ? "evening" : "night";
  return `${t(lang, `timing.${part}`)}\u00a0${clock}`;
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** One line that sums up a visit: the problem and how many medicines. */
export function gist(plan: Plan, lang: LanguageCode): string {
  const problem = lang === "en-IN" ? plan.problem : (plan.problemLocal ?? plan.problem);
  const count = plan.medicines.length;
  const meds = count === 0 ? null : count === 1 ? t(lang, "medicineOne") : t(lang, "medicineCount", { n: count });
  return [problem, meds].filter(Boolean).join(" · ");
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * The strength to show beside a medicine's name, or null when the name already
 * says it: "Dolo 650" with "650 mg" shows as just "Dolo 650".
 */
export function shownStrength(name: string, strength: string | null | undefined): string | null {
  if (!strength) return null;
  const amount = strength.match(/\d+(?:\.\d+)?/)?.[0];
  if (!amount) return strength;
  const inName = new RegExp(`(^|[^\\d.])${amount.replace(".", "\\.")}(?![\\d])`).test(name);
  return inName ? null : strength;
}

/** A medicine's name with its strength, said once. */
export function medicineLabel(m: { name: string; strength: string | null }): string {
  const strength = shownStrength(m.name, m.strength);
  // A no-break space inside the strength, so "500 mg" never splits across lines.
  return strength ? `${m.name} ${strength.replace(/ /g, "\u00a0")}` : m.name;
}
