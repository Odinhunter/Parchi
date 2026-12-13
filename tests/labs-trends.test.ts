import { describe, expect, it } from "vitest";
import { buildTrends, groupOf, plainNumber, withTrend } from "@/lib/labs/trends";
import { newPaper, type Paper, type PaperTest } from "@/lib/papers/schema";

const test = (name: string, value: string, unit: string | null, range: string | null, over: Partial<PaperTest> = {}): PaperTest => ({
  name,
  value,
  unit,
  range,
  flag: null,
  outside: null,
  unclear: false,
  ...over,
});

let n = 0;
function paper(personId: string, date: string | null, tests: PaperTest[], over: Partial<Paper> = {}): Paper {
  n++;
  return {
    ...newPaper(`p${n}`, personId, n * 1000),
    status: "confirmed",
    kind: "lab",
    date,
    confirmedAt: n * 1000,
    pageReadings: [
      { kind: "lab", dateText: null, date, facility: over.sample ? "Lab B" : "Lab A", doctor: null, patientName: null, tests, diagnoses: [], medicines: [], procedures: [] },
    ],
    ...over,
  };
}

describe("plainNumber", () => {
  it.each([
    ["7.8", 7.8],
    ["142", 142],
    [" 0.5 ", 0.5],
    ["1,20,000", 120000],
    ["4,500", 4500],
    ["1,500.5", 1500.5],
  ])("reads %s", (s, want) => expect(plainNumber(s)).toBe(want));

  it.each(["<0.5", "> 100", "7.8 H", "Positive", "Nil", "7.8%", "1,2", "12-14", "", "-3"])("does not draw %s", (s) => {
    expect(plainNumber(s)).toBeNull();
  });
});

describe("buildTrends", () => {
  it("joins the same test printed different ways across labs, oldest first", () => {
    const papers = [
      paper("lakshmi", "2026-09-02", [test("HbA1c", "7.1", "%", "4.0 - 5.6", { outside: "high" })]),
      paper("lakshmi", "2026-03-10", [test("Glycosylated Haemoglobin", "6.4", "%", "4.0 - 5.6", { outside: "high" })], { sample: true }),
    ];
    const { series } = buildTrends(papers, "lakshmi");
    expect(series).toHaveLength(1);
    const s = series[0];
    expect(s.key).toBe("c:HbA1c");
    expect(s.points.map((p) => p.value)).toEqual([6.4, 7.1]);
    expect(s.direction).toBe("higher");
    expect(s.mixedNames).toBe(true);
    expect(s.mixedLabs).toBe(true);
    expect(s.label).toBe("HbA1c");
    expect(s.sharedRange).toBe("4.0 - 5.6");
    expect(s.group).toBe("sugar");
  });

  it("never mixes two people", () => {
    const papers = [paper("lakshmi", "2026-09-02", [test("HbA1c", "7.1", "%", null)]), paper("ramesh", "2026-10-18", [test("HbA1c", "7.8", "%", null)])];
    const { series } = buildTrends(papers, "lakshmi");
    expect(series[0].readings.map((r) => r.valueText)).toEqual(["7.1"]);
  });

  it("leaves out papers the family has not checked, and checked papers with no date", () => {
    const papers = [
      paper("l", "2026-01-01", [test("HbA1c", "6.0", "%", null)], { status: "read" }),
      paper("l", null, [test("HbA1c", "6.2", "%", null)]),
      paper("l", "2026-05-01", [test("HbA1c", "6.5", "%", null)]),
    ];
    const t = buildTrends(papers, "l");
    expect(t.series[0].readings.map((r) => r.valueText)).toEqual(["6.5"]);
    expect(t.leftOut).toBe(2);
  });

  it("lists but does not draw readings that are not plain numbers, unclear, or in another unit", () => {
    const papers = [
      paper("l", "2026-01-01", [test("Haemoglobin", "11.0", "g/dL", null)]),
      paper("l", "2026-02-01", [test("Haemoglobin", "<5", "g/dL", null)]),
      paper("l", "2026-03-01", [test("Haemoglobin", "12.0", "gm/dl", null)]),
      paper("l", "2026-04-01", [test("Haemoglobin", "120", "g/L", null)]),
      paper("l", "2026-05-01", [test("Haemoglobin", "1l.5", "g/dL", null, { unclear: true })]),
    ];
    const s = buildTrends(papers, "l").series[0];
    expect(s.points.map((p) => p.value)).toEqual([11, 12]);
    expect(s.readings.map((r) => r.notDrawn)).toEqual([null, "notNumber", null, "otherUnit", "unclear"]);
    expect(s.direction).toBe("higher");
  });

  it("says 'same' only when the numbers are exactly equal", () => {
    const papers = [paper("l", "2026-01-01", [test("TSH", "2.80", "µIU/mL", null)]), paper("l", "2026-02-01", [test("TSH", "2.8", "uIU/ml", null)])];
    expect(buildTrends(papers, "l").series[0].direction).toBe("same");
  });

  it("shows a report added twice as one reading from both papers", () => {
    const a = paper("l", "2026-01-01", [test("HbA1c", "6.4", "%", null)]);
    const b = paper("l", "2026-01-01", [test("HbA1c", "6.4", "%", null)]);
    const s = buildTrends([a, b], "l").series[0];
    expect(s.readings).toHaveLength(1);
    expect(s.readings[0].paperIds).toEqual([a.id, b.id]);
  });

  it("keeps two different values on the same date", () => {
    const papers = [paper("l", "2026-01-01", [test("HbA1c", "6.4", "%", null)]), paper("l", "2026-01-01", [test("HbA1c", "6.9", "%", null)])];
    expect(buildTrends(papers, "l").series[0].points).toHaveLength(2);
  });

  it("does not group a name it is unsure of without a unit and range, and keeps unsure names off catalog lines", () => {
    const papers = [
      paper("l", "2026-01-01", [test("Glucose", "98", "mg/dl", "70 - 100"), test("Glucose, Fasting", "101", "mg/dl", "70 - 100")]),
      paper("l", "2026-02-01", [test("Glucose", "104", "mg/dl", "70-100"), test("Mystery marker", "3", null, null)]),
    ];
    const t = buildTrends(papers, "l");
    const printed = t.series.find((s) => s.how === "printed")!;
    const fasting = t.series.find((s) => s.key === "c:Fasting Blood Glucose")!;
    expect(printed.points.map((p) => p.value)).toEqual([98, 104]);
    expect(printed.group).toBe("unmatched");
    expect(fasting.points.map((p) => p.value)).toEqual([101]);
    expect(t.loose.map((r) => r.printedName)).toEqual(["Mystery marker"]);
  });

  it("leaves both readings out when one paper has the same test twice", () => {
    const papers = [paper("l", "2026-01-01", [test("Glucose", "98", "mg/dl", "70 - 100"), test("Glucose", "150", "mg/dl", "70 - 100")])];
    const t = buildTrends(papers, "l");
    expect(t.series).toHaveLength(0);
    expect(t.loose).toHaveLength(2);
  });

  it("keeps each reading's own printed high/low and draws no shared range when ranges differ", () => {
    const papers = [
      paper("l", "2026-01-01", [test("HbA1c", "6.4", "%", "4.0 - 5.6", { outside: "high" })]),
      paper("l", "2026-02-01", [test("HbA1c", "6.0", "%", "4.0 - 6.0")]),
    ];
    const s = buildTrends(papers, "l").series[0];
    expect(s.points.map((p) => p.level)).toEqual(["high", null]);
    expect(s.sharedRange).toBeNull();
  });

  it("sorts related tests together: sugar before kidney before blood", () => {
    const papers = [paper("l", "2026-01-01", [test("Haemoglobin", "12", "g/dL", null), test("Creatinine", "1.0", "mg/dL", null), test("HbA1c", "6", "%", null)])];
    expect(buildTrends(papers, "l").series.map((s) => s.group)).toEqual(["sugar", "kidney", "blood"]);
    expect(groupOf("Lipid Panel")).toBe("lipids");
    expect(groupOf("Tumor Markers")).toBe("other");
  });

  it("withTrend keeps tests with two or more drawn readings", () => {
    const papers = [paper("l", "2026-01-01", [test("HbA1c", "6", "%", null), test("TSH", "2", "µIU/mL", null)]), paper("l", "2026-02-01", [test("HbA1c", "6.2", "%", null)])];
    expect(withTrend(buildTrends(papers, "l").series).map((s) => s.label)).toEqual(["HbA1c"]);
  });
});

describe("the sample family", () => {
  it("shows Lakshmi's tests over three reports from two labs, and Ramesh's as single readings", async () => {
    const { samplePapers } = await import("@/lib/sample-papers");
    const { SAMPLE_ELDER_ID, SAMPLE_OWNER_ID } = await import("@/lib/sample-family");
    const papers = samplePapers(Date.UTC(2026, 11, 13));
    const lakshmi = buildTrends(papers, SAMPLE_OWNER_ID);
    const counts = Object.fromEntries(lakshmi.series.map((s) => [s.key, s.points.length]));
    expect(counts).toEqual({
      "c:HbA1c": 3,
      "c:Fasting Blood Glucose": 3,
      "c:Creatinine": 1,
      "c:LDL Cholesterol": 2,
      "c:Thyroid Stimulating Hormone": 3,
      "c:Hemoglobin": 3,
    });
    expect(lakshmi.loose).toEqual([]);
    const hba1c = lakshmi.series.find((s) => s.key === "c:HbA1c")!;
    expect(hba1c.points.map((p) => p.date)).toEqual(["2026-03-14", "2026-06-20", "2026-09-02"]);
    expect(hba1c.sharedRange).toBe("4.0 - 5.6");
    expect(withTrend(buildTrends(papers, SAMPLE_ELDER_ID).series)).toEqual([]);
  });

  it("has every sample high/low as the code works it out from the printed range", async () => {
    const { samplePapers } = await import("@/lib/sample-papers");
    const { outsideRange } = await import("@/lib/papers/check");
    for (const p of samplePapers(Date.UTC(2026, 11, 13))) {
      for (const t of p.pageReadings[0]!.tests) expect([t.name, t.outside]).toEqual([t.name, outsideRange(t.value, t.range)]);
    }
  });
});
