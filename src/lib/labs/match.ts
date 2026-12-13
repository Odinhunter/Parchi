import CATALOG from "./catalog.json";
import { nameVariants, primaryKey } from "./names";
import { dimensionallyCompatible, parseUnit, sameUnitKey, unitKey, type UnitInfo } from "./units";

/**
 * Which test a printed row is, so the same test on different reports can be
 * drawn as one trend. A wrong match draws a false trend, which is worse than
 * none, so this is tuned to be sure or say it is not:
 *
 *   1. propose every catalog test the printed name could be (names.ts);
 *   2. rule out tests whose unit is of another kind (a % is never a count);
 *   3. accept only an exact name or alias with a clear lead and no unit doubt.
 *
 * Ported from healthapp (supabase/functions/_shared/resolverV2.ts), which was
 * 84% right and 0% wrong on 76 names printed by real Indian labs. Dropped
 * here: the AI second opinion (Parchi asks no AI here), the model's own guess
 * at a name, the section check (Parchi's readings have no section) and the
 * range check (the catalog carries no ranges). Pure, so it is unit tested.
 */

export interface CatalogRow {
  name: string;
  aliases: string[];
  category: string;
  unit: string | null;
}

export type MatchKind = "exact_name" | "exact_alias" | "token_subset" | "fuzzy";

export interface Candidate {
  name: string;
  kind: MatchKind;
  unit: "pass" | "fail" | "unknown";
  score: number;
}

/** sure: one catalog test; unsure: several fit, or only loosely; none: nothing fits. */
export type Decision =
  | { status: "sure"; name: string; candidates: Candidate[] }
  | { status: "unsure"; candidates: Candidate[] }
  | { status: "none"; candidates: Candidate[] };

export interface TestIdentity {
  /**
   * "c:<catalog name>" when the catalog match is sure; "p:<printed name>|<unit>|<range>"
   * when it is not, so only readings printed the same way share a line; null when
   * there is not enough on the paper to group it at all (listed, never drawn).
   */
  key: string | null;
  how: "catalog" | "printed" | "none";
  /** English, for the screen: the catalog's name, or the name as printed. */
  label: string;
  category: string | null;
}

export interface Matcher {
  decide(name: string, unit: string | null): Decision;
  identify(name: string, unit: string | null, range: string | null): TestIdentity;
}

interface Indexed {
  row: CatalogRow;
  names: Set<string>;
  aliases: Set<string>;
  tokens: Set<string>;
  unit: UnitInfo;
}

/** Words too common to tell tests apart. */
const STOP_TOKENS = new Set(["count", "total", "level", "test", "serum", "blood", "plasma"]);

function trigrams(s: string): Set<string> {
  const p = `  ${s} `;
  const out = new Set<string>();
  for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3));
  return out;
}

function similarity(a: string, b: string): number {
  const A = trigrams(a);
  const B = trigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

function index(rows: readonly CatalogRow[]): Indexed[] {
  return rows.map((row) => {
    const names = new Set(nameVariants(row.name));
    const aliases = new Set<string>();
    for (const a of row.aliases) for (const v of nameVariants(a)) if (!names.has(v)) aliases.add(v);
    const tokens = new Set<string>();
    for (const k of [...names, ...aliases]) for (const w of k.split(" ")) if (w.length > 1) tokens.add(w);
    return { row, names, aliases, tokens, unit: parseUnit(row.unit) };
  });
}

function candidatesFor(rows: Indexed[], printed: string): Array<{ ix: Indexed; kind: MatchKind; nameScore: number }> {
  const variants = nameVariants(printed);
  if (!variants.length) return [];
  const query = new Set(variants.flatMap((v) => v.split(" ")).filter((w) => w.length > 1 && !STOP_TOKENS.has(w)));
  const out: Array<{ ix: Indexed; kind: MatchKind; nameScore: number }> = [];
  for (const ix of rows) {
    if (variants.some((v) => ix.names.has(v))) {
      out.push({ ix, kind: "exact_name", nameScore: 1 });
    } else if (variants.some((v) => ix.aliases.has(v))) {
      out.push({ ix, kind: "exact_alias", nameScore: 0.95 });
    } else if (query.size && [...query].every((t) => ix.tokens.has(t))) {
      // Every word of the printed name is in this test's names, e.g. "Lymphocytes"
      // against "Absolute Lymphocyte Count". Never enough to accept on its own.
      out.push({ ix, kind: "token_subset", nameScore: 0.7 });
    } else {
      let best = 0;
      for (const v of variants) {
        for (const n of ix.names) best = Math.max(best, similarity(v, n));
        if (best >= 0.75) break;
      }
      if (best >= 0.55) out.push({ ix, kind: "fuzzy", nameScore: 0.3 + best * 0.3 });
    }
  }
  return out;
}

function unitGate(printed: UnitInfo, ix: Indexed): Candidate["unit"] {
  if (!printed.key || !ix.unit.key) return "unknown";
  if (printed.dimension === "unknown" || ix.unit.dimension === "unknown") return "unknown";
  return dimensionallyCompatible(printed, ix.unit) ? "pass" : "fail";
}

function decideWith(rows: Indexed[], name: string, unit: string | null): Decision {
  const printedUnit = parseUnit(unit);
  const scored: Candidate[] = candidatesFor(rows, name).map(({ ix, kind, nameScore }) => {
    const gate = unitGate(printedUnit, ix);
    const score = nameScore + (gate === "pass" ? 0.25 : gate === "unknown" ? -0.05 : 0);
    return { name: ix.row.name, kind, unit: gate, score };
  });
  if (!scored.length) return { status: "none", candidates: [] };
  // A unit of another kind means another test, however close the name.
  const survivors = scored.filter((c) => c.unit !== "fail").sort((a, b) => b.score - a.score);
  if (!survivors.length) return { status: "none", candidates: scored.sort((a, b) => b.score - a.score) };
  const [top, next] = survivors;
  const exact = top.kind === "exact_name" || top.kind === "exact_alias";
  const clear = !next || top.score - next.score >= 0.25;
  if (exact && clear) return { status: "sure", name: top.name, candidates: survivors };
  return { status: "unsure", candidates: survivors.slice(0, 5) };
}

/** "70.00 - 100.00" and "70-100" are the same printed range. */
export function rangeKey(range: string | null | undefined): string {
  if (!range) return "";
  return range
    .toLowerCase()
    .replace(/,(?=\d{3}\b)/g, "")
    .replace(/\d+(?:\.\d+)?/g, (n) => String(Number(n)))
    .replace(/\s*(?:–|—|-|\bto\b)\s*/g, "-")
    .replace(/\s+/g, "");
}

export function createMatcher(rows: readonly CatalogRow[] = CATALOG as CatalogRow[]): Matcher {
  const indexed = index(rows);
  const byName = new Map(rows.map((r) => [r.name, r]));
  // The same printed name and unit always get the same answer, worked out once.
  const cache = new Map<string, Decision>();
  const decide = (name: string, unit: string | null): Decision => {
    const k = `${name.trim().toLowerCase()}\u0000${unitKey(unit)}`;
    let d = cache.get(k);
    if (!d) {
      d = decideWith(indexed, name, unit);
      cache.set(k, d);
    }
    return d;
  };
  return {
    decide,
    identify(name, unit, range) {
      const d = decide(name, unit);
      if (d.status === "sure") {
        return { key: `c:${d.name}`, how: "catalog", label: d.name, category: byName.get(d.name)?.category ?? null };
      }
      // Not sure: group only readings printed with the same name, unit AND range.
      // Without a unit and a range there is too little to tell two tests apart.
      const u = sameUnitKey(unit);
      const r = rangeKey(range);
      const n = primaryKey(name);
      if (!n || !u || !r) return { key: null, how: "none", label: name, category: null };
      return { key: `p:${n}|${u}|${r}`, how: "printed", label: name, category: null };
    },
  };
}

let shared: Matcher | null = null;

/** One matcher for the app (the catalog is indexed once). */
export function matcher(): Matcher {
  shared ??= createMatcher();
  return shared;
}
