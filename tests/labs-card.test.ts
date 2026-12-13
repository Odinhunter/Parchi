import { describe, expect, it } from "vitest";
import { cardTrends, foldablePapers } from "@/lib/labs/card";
import { buildTrends } from "@/lib/labs/trends";
import { sortPapers } from "@/lib/papers/check";
import type { Paper } from "@/lib/papers/schema";
import { SAMPLE_OWNER_MAR_PAPER_ID, samplePapers } from "@/lib/sample-papers";
import { SAMPLE_ELDER_ID, SAMPLE_OWNER_ID } from "@/lib/sample-family";

const papers = samplePapers(Date.UTC(2026, 11, 13));

describe("doctor card trend lines", () => {
  const lines = cardTrends(buildTrends(papers, SAMPLE_OWNER_ID).series);

  it("writes each result with its own printed high/low and full date, oldest first", () => {
    const hba1c = lines.find((l) => l.key === "c:HbA1c")!;
    expect(hba1c.title).toBe("HbA1c (%)");
    expect(hba1c.line).toMatch(/^6\.8 high \(14 Mar 2026\) → 7\.3 high \(20 Jun 2026\) → 7\.1 high \(2 Sept? 2026\)$/);
    expect(hba1c.printedAs).toBe("Glycosylated Haemoglobin, HbA1c");
    expect(hba1c.notOnLine).toBe(0);
  });

  it("puts tests whose newest result was printed high or low first, and leaves out single results", () => {
    expect(lines.map((l) => l.key)).toEqual([
      "c:Fasting Blood Glucose",
      "c:HbA1c",
      "c:Hemoglobin",
      "c:LDL Cholesterol",
      "c:Thyroid Stimulating Hormone",
    ]);
    expect(lines.find((l) => l.key === "c:Thyroid Stimulating Hormone")!.line).not.toMatch(/high|low/);
  });

  it("has no lines for someone with one report", () => {
    expect(cardTrends(buildTrends(papers, SAMPLE_ELDER_ID).series)).toEqual([]);
  });
});

describe("folding older reports on the doctor card", () => {
  const mine = (list: Paper[]) => sortPapers(list.filter((p) => p.personId === SAMPLE_OWNER_ID && p.status === "confirmed"));

  it("folds nothing that is not already on a trend line", () => {
    // March has creatinine (a single result); June prints a diagnosis. Both stay.
    const list = mine(papers);
    expect(foldablePapers(list, buildTrends(papers, SAMPLE_OWNER_ID).series, "Lakshmi Sharma").size).toBe(0);
  });

  it("folds an older test report whose every result is on a trend line", () => {
    const edited = structuredClone(papers);
    const mar = edited.find((p) => p.id === SAMPLE_OWNER_MAR_PAPER_ID)!;
    for (const r of mar.pageReadings) if (r) r.tests = r.tests.filter((t) => !/creatinine/i.test(t.name));
    expect([...foldablePapers(mine(edited), buildTrends(edited, SAMPLE_OWNER_ID).series, "Lakshmi Sharma")]).toEqual([SAMPLE_OWNER_MAR_PAPER_ID]);
  });

  it("never folds the newest test report, or another person's name", () => {
    const edited = structuredClone(papers);
    const mar = edited.find((p) => p.id === SAMPLE_OWNER_MAR_PAPER_ID)!;
    for (const r of mar.pageReadings) if (r) {
      r.tests = r.tests.filter((t) => !/creatinine/i.test(t.name));
      r.patientName = "Mrs. Sunita Verma";
    }
    expect(foldablePapers(mine(edited), buildTrends(edited, SAMPLE_OWNER_ID).series, "Lakshmi Sharma").size).toBe(0);
  });
});
