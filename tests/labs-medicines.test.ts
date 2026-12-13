import { describe, expect, it } from "vitest";
import { dayStart, savedMedicines } from "@/lib/labs/medicines";
import type { Medicine, Plan } from "@/lib/plan";
import type { Visit } from "@/lib/types";

const med = (name: string, over: Partial<Medicine> = {}): Medicine => ({
  id: name.toLowerCase(),
  name,
  strength: "500 mg",
  timing: ["morning"],
  food: null,
  days: null,
  nameStatus: "verified",
  ...over,
});

let n = 0;
const visit = (personId: string, iso: string, medicines: Medicine[], speaker: Plan["speaker"] = "doctor"): Visit => ({
  id: `v${++n}`,
  personId,
  createdAt: dayStart(iso) + 10 * 60 * 60 * 1000,
  plan: { forWhom: "self", speaker, problem: null, problemLocal: null, medicines, nextStep: null, nextStepLocal: null },
  transcript: "",
  english: "",
  language: "en-IN",
  audio: null,
  audioType: null,
  sample: false,
});

const from = dayStart("2026-03-14");
const to = dayStart("2026-12-13");

describe("savedMedicines", () => {
  it("lists this person's medicines in the time, oldest first, with who said them", () => {
    const visits = [
      visit("l", "2026-12-08", [med("Metformin"), med("Amlodipine", { strength: "5 mg", days: 30 })]),
      visit("l", "2026-08-07", [med("Amoxicillin", { days: 5 })], "patient"),
      visit("r", "2026-09-01", [med("Azithromycin", { days: 3 })]),
    ];
    const out = savedMedicines(visits, "l", from, to);
    expect(out.map((m) => m.name)).toEqual(["Amoxicillin", "Metformin", "Amlodipine"]);
    expect(out[0]).toMatchObject({ days: 5, byDoctor: false });
    expect(out[1]).toMatchObject({ days: null, byDoctor: true });
  });

  it("includes a course that was still running at the start, but not an open-ended one from before", () => {
    const visits = [visit("l", "2026-03-01", [med("Iron", { days: 30 })]), visit("l", "2026-01-01", [med("Thyronorm", { strength: "50 mcg" })])];
    expect(savedMedicines(visits, "l", from, to).map((m) => m.name)).toEqual(["Iron"]);
  });

  it("keeps an unclear name flagged until the family has checked it", () => {
    const visits = [visit("l", "2026-04-01", [med("Metfornin", { nameStatus: "unclear" }), med("Amlodipine", { nameStatus: "unclear", checkedAt: 1 })])];
    expect(savedMedicines(visits, "l", from).map((m) => m.toCheck)).toEqual([true, false]);
  });

  it("has no end unless one is given", () => {
    expect(savedMedicines([visit("l", "2026-12-20", [med("Metformin")])], "l", from).map((m) => m.name)).toEqual(["Metformin"]);
  });

  it("leaves out anything after the end", () => {
    expect(savedMedicines([visit("l", "2026-12-20", [med("Metformin")])], "l", from, to)).toEqual([]);
  });

  it("shows the same medicine and strength said again once, with the later dates; a new strength is its own entry", () => {
    const visits = [
      visit("l", "2026-04-01", [med("Metformin", { salt: "Metformin" })]),
      visit("l", "2026-05-01", [med("Glycomet", { salt: "Metformin", strength: "500 milligrams" })]),
      visit("l", "2026-06-01", [med("Metformin", { strength: "1000 mg" })]),
    ];
    const out = savedMedicines(visits, "l", from, to);
    expect(out.map((m) => `${m.name} ${m.strength}`)).toEqual(["Metformin 500 mg", "Metformin 1000 mg"]);
    expect(out[0].againAt).toEqual([dayStart("2026-05-01")]);
  });
});
