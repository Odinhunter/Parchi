import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import CATALOG from "@/lib/labs/catalog.json";
import { createMatcher, rangeKey, type CatalogRow } from "@/lib/labs/match";
import { invertComma, nameVariants, primaryKey } from "@/lib/labs/names";
import { parseUnit, sameUnitKey, unitKey } from "@/lib/labs/units";
import corpus from "./fixtures/observed-names.json";

const m = createMatcher();
const sure = (name: string, unit: string | null) => {
  const d = m.decide(name, unit);
  return d.status === "sure" ? d.name : null;
};

type Obs = { source: string; printed_name: string; unit: string | null; ref: string | null; expect_canonical: string };
const observations = corpus.observations as Obs[];

describe("matching names real Indian labs print (healthapp's corpus, 76 names, 3 labs)", () => {
  const results = observations.map((o) => ({ o, d: m.decide(o.printed_name, o.unit) }));
  const accepted = results.filter((r) => r.d.status === "sure");

  it("never matches a name to the wrong test", () => {
    const wrong = accepted.filter((r) => r.d.status === "sure" && r.d.name !== r.o.expect_canonical);
    expect(wrong.map((r) => `${r.o.printed_name} [${r.o.unit}]`)).toEqual([]);
  });

  it("matches at least as many as healthapp did (64 of 76)", () => {
    expect(accepted.length).toBeGreaterThanOrEqual(64);
  });
});

describe("names on Parchi's papers", () => {
  it.each([
    ["HbA1c", "%", "HbA1c"],
    ["Glycosylated Haemoglobin", "%", "HbA1c"],
    ["Glucose, Fasting", "mg/dL", "Fasting Blood Glucose"],
    ["Fasting Blood Sugar", "mg/dl", "Fasting Blood Glucose"],
    ["FBS", "mg/dl", "Fasting Blood Glucose"],
    ["Glucose (PP)", "mg/dl", "Postprandial Blood Glucose"],
    ["Glucose, Post Prandial", "mg/dl", "Postprandial Blood Glucose"],
    ["Creatinine, Serum", "mg/dL", "Creatinine"],
    ["S. Creatinine", "mg/dl", "Creatinine"],
    ["Cholesterol, Total", "mg/dL", "Total Cholesterol"],
    ["LDL Cholesterol", "mg/dL", "LDL Cholesterol"],
    ["Potassium", "mmol/L", "Potassium"],
    ["Haemoglobin", "g/dL", "Hemoglobin"],
    ["Hb", "gm/dl", "Hemoglobin"],
    ["TSH", "µIU/mL", "Thyroid Stimulating Hormone"],
    ["Vitamin D, 25-Hydroxy", "ng/ml", "Vitamin D (25-OH)"],
    ["Platelet Count", "lakhs/cumm", "Platelet Count"],
  ])("%s (%s) is %s", (name, unit, want) => {
    expect(sure(name, unit)).toBe(want);
  });
});

describe("tests that must never be merged", () => {
  it("keeps urea and urea nitrogen (BUN) apart", () => {
    expect(sure("Urea", "mg/dl")).toBe("Blood Urea");
    expect(sure("S. Urea", "mg/dl")).toBe("Blood Urea");
    expect(sure("BUN", "mg/dl")).toBe("Blood Urea Nitrogen");
  });

  it("keeps 25-OH vitamin D and 1,25-dihydroxy vitamin D apart", () => {
    expect(sure("Vitamin D, 25-Hydroxy", "ng/ml")).toBe("Vitamin D (25-OH)");
    expect(sure("1,25-Dihydroxy Vitamin D", "pg/mL")).toBe("1,25-Dihydroxy Vitamin D");
    expect(sure("Vitamin D, 25-Hydroxy", "ng/ml")).not.toBe(sure("1,25-Dihydroxy Vitamin D", "pg/mL"));
  });

  it("keeps RDW-CV (%) and RDW-SD (fL) apart, and an RDW in fL off the % test", () => {
    expect(sure("RDW-CV", "%")).toBe("Red Cell Distribution Width");
    expect(sure("RDW-SD", "fL")).toBe("Red Cell Distribution Width (SD)");
    expect(sure("RDW", "fL")).toBeNull();
  });

  it("keeps a lymphocyte % and a lymphocyte count on different lines", () => {
    const pct = m.identify("Lymphocytes", "%", "20 - 40");
    const count = m.identify("Lymphocytes", "thou/mm3", "1.0 - 3.0");
    expect(pct.key).toBe("c:Lymphocytes");
    expect(count.key).not.toBe(pct.key);
  });

  it.each(["Glucose", "Sugar", "Blood Sugar", "Blood Glucose"])("never takes a bare %s as fasting glucose", (name) => {
    expect(sure(name, "mg/dl")).toBeNull();
  });
});

describe("grouping keys", () => {
  it("groups a sure match by the catalog name", () => {
    expect(m.identify("Glycosylated Haemoglobin", "%", "4 - 5.6")).toMatchObject({ key: "c:HbA1c", how: "catalog", label: "HbA1c" });
  });

  it("groups an unsure name only with the same printed name, unit and range", () => {
    const a = m.identify("Glucose", "mg/dl", "70 - 100");
    const b = m.identify("glucose", "mg/dL", "70.00-100.00");
    const random = m.identify("Glucose", "mg/dl", "< 140");
    expect(a.how).toBe("printed");
    expect(a.key).toBe(b.key);
    expect(random.key).not.toBe(a.key);
  });

  it("does not group an unsure name with no unit or no printed range", () => {
    expect(m.identify("Glucose", null, "70 - 100").key).toBeNull();
    expect(m.identify("Glucose", "mg/dl", null).key).toBeNull();
  });

  it("reads printed ranges the same however they are spaced", () => {
    expect(rangeKey("70 - 100")).toBe(rangeKey("70.00 – 100.00"));
    expect(rangeKey("70 to 100")).toBe("70-100");
    expect(rangeKey("< 200")).toBe("<200");
    expect(rangeKey("1,50,000 - 4,10,000")).not.toBe(rangeKey("150 - 410"));
  });
});

describe("names", () => {
  it("turns a comma name around", () => {
    expect(invertComma("Glucose, Fasting")).toBe("Fasting Glucose");
    expect(invertComma("Vitamin D, 25-Hydroxy")).toBe("25-Hydroxy Vitamin D");
    expect(invertComma("1,25-Dihydroxy Vitamin D")).toBeNull();
    expect(invertComma("HbA1c")).toBeNull();
    expect(invertComma("A, B, C")).toBeNull();
  });

  it("folds British spellings and specimen words", () => {
    expect(nameVariants("Haemoglobin")).toContain("hemoglobin");
    expect(nameVariants("Creatinine - Serum")).toContain("creatinine");
    expect(nameVariants("Creatinine (Urine)")).not.toContain("creatinine");
    expect(primaryKey("  HbA1c ")).toBe("hba1c");
  });
});

describe("units", () => {
  it("folds only spellings of exactly the same unit", () => {
    expect(sameUnitKey("gm/dl")).toBe(sameUnitKey("g/dL"));
    expect(sameUnitKey("thou/mm3")).toBe(sameUnitKey("×10³/µL"));
    expect(sameUnitKey("10^3/uL")).toBe(sameUnitKey("K/µL"));
    expect(sameUnitKey("mill/mm3")).toBe(sameUnitKey("10^6/µL"));
    expect(sameUnitKey("µIU/mL")).toBe(sameUnitKey("mIU/L"));
    expect(sameUnitKey("IU/L")).toBe(sameUnitKey("U/L"));
    expect(sameUnitKey("fL")).toBe(sameUnitKey("cu.microns"));
  });

  it("never treats different units as one", () => {
    expect(sameUnitKey("mEq/L")).not.toBe(sameUnitKey("mmol/L"));
    expect(sameUnitKey("g/dL")).not.toBe(sameUnitKey("g/L"));
    expect(sameUnitKey("mg/dL")).not.toBe(sameUnitKey("mmol/L"));
    expect(sameUnitKey("lakhs/cumm")).not.toBe(sameUnitKey("10^3/µL"));
    expect(sameUnitKey("ng/dL")).not.toBe(sameUnitKey("ng/mL"));
  });

  it("reads superscripts before Unicode folding", () => {
    expect(unitKey("×10³/µL")).toBe("10^3/ul");
    expect(parseUnit("×10³/µL").dimension).toBe("count_per_volume");
  });
});

describe("catalog", () => {
  const rows = CATALOG as CatalogRow[];

  it("has no alias that belongs to two tests, once normalized", () => {
    const owner = new Map<string, string>();
    const clashes: string[] = [];
    for (const r of rows) {
      for (const s of new Set([r.name, ...r.aliases].map(primaryKey))) {
        const prior = owner.get(s);
        if (prior && prior !== r.name) clashes.push(`${s}: ${prior} / ${r.name}`);
        owner.set(s, r.name);
      }
    }
    expect(clashes).toEqual([]);
  });

  it("has no one-letter or number-only alias (the old '1' alias of 1,25-D)", () => {
    const bad = rows.flatMap((r) => r.aliases.filter((a) => a.trim().length <= 1 || /^[\d\s.,]+$/.test(a)).map((a) => `${r.name}: ${a}`));
    expect(bad).toEqual([]);
  });

  it("carries healthapp's alias fixes (20260824)", () => {
    const row = (n: string) => rows.find((r) => r.name === n);
    expect(row("Blood Urea Nitrogen")?.aliases).not.toContain("S. Urea");
    expect(row("Red Cell Distribution Width")?.aliases).not.toContain("RDW-SD");
    expect(row("Red Cell Distribution Width (SD)")?.unit).toBe("fL");
  });
});

/**
 * Every grouping the matcher makes for the corpus and Parchi's own names, kept
 * in a file. A matcher or catalog change that moves any of them fails here, so
 * it is seen and reviewed. To accept a reviewed change:
 *   UPDATE_GOLDEN=1 npx vitest run tests/labs-match.test.ts
 */
describe("golden groupings", () => {
  const file = new URL("./fixtures/labs-golden.json", import.meta.url);
  const extra: Array<[string, string | null]> = [
    ["Glucose, Fasting", "mg/dL"],
    ["Glucose (PP)", "mg/dl"],
    ["Cholesterol, Total", "mg/dL"],
    ["Vitamin D, 25-Hydroxy", "ng/ml"],
    ["Urea", "mg/dl"],
    ["Glucose", "mg/dl"],
    ["Blood Sugar", "mg/dl"],
    ["Sugar", "mg/dl"],
  ];
  const now = [...observations.map((o) => [o.printed_name, o.unit] as [string, string | null]), ...extra].map(([name, unit]) => {
    const d = m.decide(name, unit);
    return { name, unit, status: d.status, test: d.status === "sure" ? d.name : null };
  });

  it("match the reviewed file", () => {
    if (process.env.UPDATE_GOLDEN || !existsSync(file)) writeFileSync(file, `${JSON.stringify(now, null, 1)}\n`);
    expect(now).toEqual(JSON.parse(readFileSync(file, "utf8")));
  });
});
