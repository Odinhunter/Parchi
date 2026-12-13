/**
 * Units, for two different jobs:
 *
 * 1. Matching a name to the catalog (match.ts): a unit of the wrong KIND rules
 *    a test out. RDW-CV is a % and RDW-SD is in fL; "Lymphocytes" is printed
 *    twice on one report, once as % and once as a count. So every unit has a
 *    dimension, and a % can never be matched to a test measured in fL.
 *
 * 2. Drawing a trend (trends.ts): only readings in the SAME unit share a line.
 *    `sameUnitKey` folds spellings that mean exactly the same quantity
 *    (gm/dl = g/dL, thou/mm3 = 10^3/µL). Nothing is ever converted: a misread
 *    unit then shows as a separate line, never as a point 10 times off that
 *    looks right.
 *
 * Ported from healthapp (supabase/functions/_shared/units.ts). Changed here:
 * mEq/L and mmol/L are no longer treated as the same (wrong for calcium and
 * magnesium), Indian count units (lakhs/cumm) are known, and the conversion
 * code is gone.
 */

export type Dimension =
  | "fraction"
  | "mass_per_volume"
  | "substance_per_volume"
  | "count_per_volume"
  | "volume"
  | "mass"
  | "activity_per_volume"
  | "pressure"
  | "time"
  | "osmolality"
  | "per_field"
  | "rate"
  | "dimensionless"
  | "unknown";

export interface UnitInfo {
  raw: string;
  /** Lowercased, symbols folded, spaces removed. */
  key: string;
  dimension: Dimension;
}

const DIMENSION: Record<string, Dimension> = {
  "%": "fraction",
  percent: "fraction",
  pct: "fraction",

  "g/dl": "mass_per_volume",
  "gm/dl": "mass_per_volume",
  "gms/dl": "mass_per_volume",
  "g/l": "mass_per_volume",
  "mg/dl": "mass_per_volume",
  "mgs/dl": "mass_per_volume",
  "mg/l": "mass_per_volume",
  "mg/ml": "mass_per_volume",
  "ug/dl": "mass_per_volume",
  "ug/l": "mass_per_volume",
  "ug/ml": "mass_per_volume",
  "ng/dl": "mass_per_volume",
  "ng/l": "mass_per_volume",
  "ng/ml": "mass_per_volume",
  "pg/dl": "mass_per_volume",
  "pg/ml": "mass_per_volume",
  "mg/24h": "mass_per_volume",
  "mg/g": "mass_per_volume",

  "mmol/l": "substance_per_volume",
  // Same dimension for matching, but never the same unit on a trend (valence).
  "meq/l": "substance_per_volume",
  "umol/l": "substance_per_volume",
  "nmol/l": "substance_per_volume",
  "pmol/l": "substance_per_volume",
  "mol/l": "substance_per_volume",

  "10^3/ul": "count_per_volume",
  "10*3/ul": "count_per_volume",
  "thou/mm3": "count_per_volume",
  "thousand/mm3": "count_per_volume",
  "thou/ul": "count_per_volume",
  "thou/cumm": "count_per_volume",
  "k/ul": "count_per_volume",
  "10^9/l": "count_per_volume",
  "10^6/ul": "count_per_volume",
  "10*6/ul": "count_per_volume",
  "mill/mm3": "count_per_volume",
  "mill/cumm": "count_per_volume",
  "million/ul": "count_per_volume",
  "million/mm3": "count_per_volume",
  "million/cumm": "count_per_volume",
  "m/ul": "count_per_volume",
  "10^12/l": "count_per_volume",
  "cells/ul": "count_per_volume",
  "cells/cumm": "count_per_volume",
  "/ul": "count_per_volume",
  "/cumm": "count_per_volume",
  "/mm3": "count_per_volume",
  "lakhs/cumm": "count_per_volume",
  "lakh/cumm": "count_per_volume",
  "lakhs/mm3": "count_per_volume",
  "lakhs/ul": "count_per_volume",
  "lacs/cumm": "count_per_volume",

  fl: "volume",
  "um^3": "volume",
  "cu.microns": "volume",
  pg: "mass",

  "u/l": "activity_per_volume",
  "iu/l": "activity_per_volume",
  "u/ml": "activity_per_volume",
  "iu/ml": "activity_per_volume",
  "miu/ml": "activity_per_volume",
  "uiu/ml": "activity_per_volume",
  "miu/l": "activity_per_volume",
  "au/ml": "activity_per_volume",

  mmhg: "pressure",
  seconds: "time",
  sec: "time",
  s: "time",
  minutes: "time",
  min: "time",
  "mosm/kg": "osmolality",
  "/hpf": "per_field",
  "/lpf": "per_field",
  "ml/min/1.73m^2": "rate",
  "ml/min/1.73m2": "rate",
  ph: "dimensionless",
  ratio: "dimensionless",
  index: "dimensionless",
  titer: "dimensionless",
  titre: "dimensionless",
  ai: "dimensionless",
  score: "dimensionless",
};

/**
 * Spellings of exactly the same quantity, folded to one. Only true identities:
 * 1 mm3 = 1 µL, µIU/mL = mIU/L, IU/L = U/L for enzymes, µm³ = fL.
 */
const SAME: Record<string, string> = {
  percent: "%",
  pct: "%",
  "gm/dl": "g/dl",
  "gms/dl": "g/dl",
  "mgs/dl": "mg/dl",
  "10*3/ul": "10^3/ul",
  "thou/mm3": "10^3/ul",
  "thousand/mm3": "10^3/ul",
  "thou/ul": "10^3/ul",
  "thou/cumm": "10^3/ul",
  "k/ul": "10^3/ul",
  "10^9/l": "10^3/ul",
  "10*6/ul": "10^6/ul",
  "mill/mm3": "10^6/ul",
  "mill/cumm": "10^6/ul",
  "million/ul": "10^6/ul",
  "million/mm3": "10^6/ul",
  "million/cumm": "10^6/ul",
  "m/ul": "10^6/ul",
  "10^12/l": "10^6/ul",
  "cells/ul": "/ul",
  "cells/cumm": "/ul",
  "/cumm": "/ul",
  "/mm3": "/ul",
  "lakh/cumm": "lakhs/cumm",
  "lakhs/mm3": "lakhs/cumm",
  "lakhs/ul": "lakhs/cumm",
  "lacs/cumm": "lakhs/cumm",
  "um^3": "fl",
  "cu.microns": "fl",
  "iu/l": "u/l",
  "uiu/ml": "miu/l",
  seconds: "s",
  sec: "s",
  minutes: "min",
  "ml/min/1.73m2": "ml/min/1.73m^2",
  titer: "titre",
};

/** "×10³/µL" -> "10^3/ul", "mg/dL" -> "mg/dl", "µIU/mL" -> "uiu/ml". */
export function unitKey(raw: string | null | undefined): string {
  // Superscripts first: Unicode normalization would turn "10³" into "103".
  return (raw ?? "")
    .replace(/³/g, "^3")
    .replace(/²/g, "^2")
    .replace(/[µμ]/g, "u")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[×✕]/g, "x")
    .replace(/\s+/g, "")
    .replace(/^x(?=\d)/, "")
    .replace(/\.$/, "");
}

export function parseUnit(raw: string | null | undefined): UnitInfo {
  const key = unitKey(raw);
  if (!key) return { raw: raw ?? "", key: "", dimension: "dimensionless" };
  return { raw: raw ?? "", key, dimension: DIMENSION[key] ?? "unknown" };
}

/**
 * Whether a printed unit could belong to a test measured in another unit.
 * An unknown unit is not judged either way (it neither passes nor fails).
 */
export function dimensionallyCompatible(a: UnitInfo, b: UnitInfo): boolean {
  if (a.dimension === "unknown" || b.dimension === "unknown") return true;
  return a.dimension === b.dimension;
}

/** The key two readings must share to be drawn on one line ("" when no unit was printed). */
export function sameUnitKey(raw: string | null | undefined): string {
  const key = unitKey(raw);
  return SAME[key] ?? key;
}
