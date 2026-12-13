/**
 * A test name as a lab printed it, turned into the SET of keys it could be
 * looked up under. A set, because one printed cell often carries several
 * valid names: "Packed Cell Volume (PCV)" is both "packed cell volume" and
 * "pcv"; "Haematocrit/Packed Cell Volume" is two names.
 *
 * Ported from healthapp (supabase/functions/_shared/normalizeName.ts), where
 * it was measured against 76 names printed by real Indian labs. Added here:
 * comma inversion ("Glucose, Fasting" is "Fasting Glucose"), the way Parchi's
 * photo reading often writes names.
 *
 * Nothing in this file decides anything: it only proposes keys. match.ts
 * decides, and always checks the unit too.
 */

/** British and Indian spellings folded to one form. */
const SPELLING: [RegExp, string][] = [
  [/\bhaemoglobin\b/g, "hemoglobin"],
  [/\bhaematocrit\b/g, "hematocrit"],
  [/\bhaemat/g, "hemat"],
  [/\bhaem/g, "hem"],
  [/\bleucocyte\b/g, "leukocyte"],
  [/\bleucocytes\b/g, "leukocytes"],
  [/\banaemia\b/g, "anemia"],
  [/\boesoph/g, "esoph"],
  [/\bsulphate\b/g, "sulfate"],
  [/\bglobuline\b/g, "globulin"],
  [/\bcalcuim\b/g, "calcium"],
  [/\bimpedence\b/g, "impedance"],
];

/**
 * Specimen words that do not change the test: blood is the default, so
 * "Serum Creatinine", "Creatinine - serum" and "Creatinine" are one test.
 * Urine, CSF, stool and fluid are left out on purpose: "Creatinine (Urine)"
 * is a different test, and stripping them would merge two tests.
 */
const BLOOD_SPECIMEN = ["serum", "plasma", "blood", "whole blood", "sr", "s", "p", "b", "edta"];

/** Method notes labs add. Never part of which test it is. */
const METHOD_WORDS = [
  "clia", "cmia", "elisa", "eclia", "meia", "hplc", "photometry", "colorimetric",
  "turbidimetry", "turbidimetric", "nephelometry", "immunoturbidimetry", "calculated",
  "estimated", "direct", "indirect", "automated", "flow cytometry", "impedance",
  "spectrophotometry", "enzymatic", "kinetic", "chemiluminescence", "rt pcr", "pcr",
];

/** "Direct" and "indirect" ARE the test for bilirubin and Coombs; these keep them. */
const METHOD_EXEMPT = /bilirubin|coombs|ldl|hdl/i;

/** Parenthesised specimens carry identity ("Creatinine (Urine)"), so they are kept whole. */
const SPECIMEN_PAREN = new Set([
  "urine", "serum", "plasma", "blood", "whole blood", "csf", "stool", "fluid",
  "spot", "random", "24h", "24 h", "24 hr", "24 hour", "saliva", "sputum",
]);

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

function baseNormalize(s: string): string {
  let out = s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[µμ]/g, "u")
    .replace(/[’']/g, "")
    .replace(/[.,;:]+/g, " ")
    .replace(/_+/g, " ");
  for (const [re, to] of SPELLING) out = out.replace(re, to);
  return collapse(out);
}

/**
 * "Glucose, Fasting" -> "Fasting Glucose"; "Vitamin D, 25-Hydroxy" ->
 * "25-Hydroxy Vitamin D". Only one ", " (comma and space) with a word on the
 * left, so "1,25-Dihydroxy Vitamin D" is never turned around.
 */
export function invertComma(printed: string): string | null {
  const m = printed.trim().match(/^([A-Za-z][^,]*?),\s+([^,]+)$/);
  if (!m) return null;
  return collapse(`${m[2]} ${m[1]}`);
}

function stripBloodSpecimen(s: string): string {
  let out = s;
  let changed = true;
  while (changed) {
    changed = false;
    for (const sp of BLOOD_SPECIMEN) {
      const trail = new RegExp(`[\\s\\-–]+${sp}$`);
      if (trail.test(out)) {
        out = collapse(out.replace(trail, ""));
        changed = true;
      }
      const lead = new RegExp(`^${sp}[\\s\\-–]+`);
      if (lead.test(out)) {
        out = collapse(out.replace(lead, ""));
        changed = true;
      }
    }
    // A specimen welded on when the space was lost ("Non HDL Cholesterolserum").
    // Only multi-letter markers, so a plural "s" is never eaten.
    const weld = out.match(/^(.*[a-z]{4,}?)(serum|plasma|blood)$/);
    if (weld && weld[1].length >= 4) {
      out = collapse(weld[1]);
      changed = true;
    }
  }
  return out;
}

function stripMethodNotes(s: string): string {
  if (METHOD_EXEMPT.test(s)) return s;
  return collapse(
    s.replace(/\(([^)]*)\)/g, (whole, inner: string) => {
      const t = collapse(String(inner));
      const isMethod = METHOD_WORDS.some((m) => t === m || t === `by ${m}` || t.startsWith(`${m} `));
      return isMethod ? " " : whole;
    }),
  );
}

/** "x (y)" -> "x (y)", "x y", and also "x" and "y" unless y is a specimen. */
function expandParenthetical(s: string): string[] {
  const out = [s];
  const m = s.match(/^(.*?)\s*\(([^)]+)\)\s*(.*)$/);
  if (m) {
    const outside = collapse(`${m[1]} ${m[3]}`);
    const inside = collapse(m[2]);
    out.push(collapse(s.replace(/[()]/g, " ")));
    if (!SPECIMEN_PAREN.has(inside)) {
      if (outside) out.push(outside);
      if (inside) out.push(inside);
    }
  }
  return out;
}

/** Alternates a lab joined in one cell, on "/" and " - ". */
function splitAlternates(s: string): string[] {
  const out = [s];
  if (s.includes("/")) {
    // Only when both sides are words, so ratio names stay whole.
    const parts = s.split("/").map(collapse).filter((p) => /^[a-z][a-z ]{2,}$/.test(p));
    if (parts.length > 1 && !/ratio|index/.test(s)) out.push(...parts);
  }
  if (/\s[-–]\s/.test(s)) {
    const parts = s.split(/\s[-–]\s/).map(collapse).filter(Boolean);
    if (parts.length > 1) out.push(...parts);
  }
  return out;
}

function depluralize(s: string): string {
  return collapse(
    s
      .split(" ")
      .map((w) => (w.length > 4 && /[a-z]{3}s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w))
      .join(" "),
  );
}

function stripFiller(s: string): string {
  return collapse(s.replace(/\b(test|level|levels|quantification|quantitative|value|estimation|profile)\b/g, " "));
}

/** Every key this printed name could be looked up under, most specific first. */
export function nameVariants(printed: string | null | undefined): string[] {
  if (!printed) return [];
  const seen = new Set<string>();
  const push = (v: string) => {
    const t = collapse(v);
    if (t) seen.add(t);
  };
  const inverted = invertComma(printed);
  for (const form of inverted ? [printed, inverted] : [printed]) {
    const base = baseNormalize(form);
    if (!base) continue;
    const stage1 = [base, stripMethodNotes(base)];
    const stage2 = stage1.flatMap(expandParenthetical);
    const stage3 = stage2.flatMap(splitAlternates);
    const stage4 = stage3.flatMap((s) => [s, stripBloodSpecimen(s)]);
    const stage5 = stage4.flatMap((s) => [s, stripFiller(s)]);
    for (const s of stage5) {
      push(s);
      push(depluralize(s));
      push(s.replace(/[^a-z0-9]/g, ""));
      push(depluralize(s).replace(/[^a-z0-9]/g, ""));
    }
  }
  return [...seen];
}

/** One stable key for a printed name: what readings with no catalog match are grouped by. */
export function primaryKey(printed: string | null | undefined): string {
  return nameVariants(printed)[0] ?? "";
}
