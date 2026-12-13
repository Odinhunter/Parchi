import interviewAudio from "@/lib/interview-audio.json";
import { strings } from "@/i18n";
import { LANGUAGES } from "@/lib/languages";
import { existsSync } from "node:fs";
import { cardHistory } from "@/lib/background/card";
import { sampleBackground } from "@/lib/sample-background";
import { describe, expect, it } from "vitest";
import { emptyBackground, type BackgroundItem, type ConditionItem } from "@/lib/background/schema";
import { CONDITIONS, findCodes } from "@/lib/background/lexicon";
import { RawTurn, verifyTurn } from "@/lib/background/verify";
import { applyReviewChange, namesItem, verifyReview, type RawReview, type ReviewListItem } from "@/lib/background/review";
import {
  applyReview,
  asksHabits,
  asksPregnancy,
  defaultAnswerer,
  nextOpenTopic,
  progress,
  reduce,
  snapshot,
  startInterview,
  type InterviewState,
} from "@/lib/interview/machine";
import { affirmedCodes, bareAnswer, negatedNear, parseRelations, parseSince, parseTreatment, soundsUnsure } from "@/lib/interview/quick";
import type { Person } from "@/lib/people";

const NOW = new Date("2026-12-12T10:00:00+05:30").getTime();
const self = { by: "self" as const, answerer: null, via: "tap" as const, at: NOW };

function condition(code: string, label: string, extra: Partial<ConditionItem> = {}): ConditionItem {
  return {
    id: `c-${code}-${Math.random().toString(36).slice(2, 7)}`,
    topic: "conditions",
    labelEn: label,
    labelLocal: null,
    code,
    words: null,
    unsure: false,
    source: self,
    since: null,
    treatment: [],
    ...extra,
  };
}

const person = (over: Partial<Person> = {}): Person => ({
  id: "p1",
  name: "Lakshmi",
  relation: "mother",
  language: "hi-IN",
  birthYear: 1962,
  sex: "F",
  createdAt: 0,
  sample: false,
  ...over,
});

describe("bareAnswer", () => {
  it("reads plain answers in every script", () => {
    for (const no of ["no", "Nahi", "नहीं", "कुछ नहीं जी", "না", "नाही", "இல்லை", "లేదు", "ନାହିଁ", "ના", "nahi hai"]) expect(bareAnswer(no), no).toBe("no");
    for (const yes of ["haan", "हाँ जी", "yes", "হ্যাঁ", "ஆமா", "అవును", "હા"]) expect(bareAnswer(yes), yes).toBe("yes");
    for (const u of ["pata nahi", "पता नहीं", "I don't know", "জানি না", "தெரியாது", "ખબર નથી"]) expect(bareAnswer(u), u).toBe("unknown");
    expect(bareAnswer("baad mein")).toBe("stop");
    expect(bareAnswer("skip")).toBe("declined");
  });

  it("is not bare when anything else is said", () => {
    expect(bareAnswer("nahi, bas BP hai")).toBeNull();
    expect(bareAnswer("haan sugar hai")).toBeNull();
    expect(bareAnswer("")).toBeNull();
    expect(bareAnswer("haan nahi")).toBeNull();
  });
});

describe("parseSince", () => {
  it("works out years in code", () => {
    expect(parseSince("10 saal se", NOW)).toMatchObject({ year: 2016, approx: true });
    expect(parseSince("2015 से", NOW)).toMatchObject({ year: 2015, approx: false });
    expect(parseSince("२०१२ में", NOW)).toMatchObject({ year: 2012 });
    expect(parseSince("bachpan se", NOW)).toMatchObject({ childhood: true, year: null });
    expect(parseSince("pichle saal", NOW)).toMatchObject({ year: 2025 });
    expect(parseSince("6 महीने से", NOW)).toMatchObject({ year: 2026, approx: true });
    expect(parseSince("दस साल", NOW)).toMatchObject({ year: 2016 });
  });

  it("returns null when no time is said", () => {
    expect(parseSince("jab beta hua tha", NOW)).toBeNull();
    expect(parseSince("insulin", NOW)).toBeNull();
  });
});

describe("slot parsers", () => {
  it("reads treatment, relations and hedges", () => {
    expect(parseTreatment("goli leta hoon")).toEqual(["tablets"]);
    expect(parseTreatment("insulin aur goli dono")).toEqual(["insulin", "tablets"]);
    expect(parseTreatment("kuch nahi")).toEqual(["none"]);
    expect(parseRelations("mummy ko aur papa ko")).toEqual(["mother", "father"]);
    expect(parseRelations("મારા પપ્પાને")).toEqual(["father"]); // "મા" inside "મારા" is not "mother"
    expect(soundsUnsure("shayad BP hai")).toBe(true);
    expect(negatedNear("BP hai, sugar nahi", "BP hai")).toBe(false);
    expect(negatedNear("BP hai, sugar nahi", "sugar")).toBe(true);
  });

  it("matches common names across languages", () => {
    expect(findCodes("sugar hai aur BP bhi", CONDITIONS)).toEqual(["diabetes", "hypertension"]);
    expect(findCodes("मुझे शुगर है", CONDITIONS)).toEqual(["diabetes"]);
    expect(findCodes("gas", CONDITIONS)).toEqual(["acidity"]);
    expect(findCodes("Las Vegas", CONDITIONS)).toEqual([]);
  });
});

describe("verifyTurn", () => {
  const raw = (items: Array<Partial<RawTurn["items"][number]>>, intent: RawTurn["intent"] = "answer"): RawTurn => ({
    intent,
    items: items.map((i) => ({
      topic: "conditions",
      label_en: "x",
      label_local: null,
      quote: null,
      since_quote: null,
      treatment: [],
      relation_quote: null,
      category: null,
      reaction_quote: null,
      kind: null,
      for_what_en: null,
      ...i,
    })),
  });
  let n = 0;
  const opts = (transcript: string) => ({ transcript, now: NOW, source: { ...self, via: "voice" as const }, newId: () => `id${n++}` });

  it("drops anything not quoted from the answer", () => {
    const out = verifyTurn(raw([{ label_en: "Diabetes", quote: "sugar hai" }, { label_en: "Asthma", quote: "dama hai" }]), opts("haan sugar hai 10 saal se"));
    expect(out.items.map((i) => i.labelEn)).toEqual(["Diabetes"]);
    expect(out.dropped).toBe(1);
  });

  it("uses the word list for names and code for years", () => {
    const out = verifyTurn(raw([{ label_en: "sugar disease", quote: "sugar hai", since_quote: "10 saal se", treatment: ["tablets", "insulin"] }]), opts("sugar hai 10 saal se, goli leta hoon"));
    const item = out.items[0] as ConditionItem;
    expect(item.labelEn).toBe("Diabetes");
    expect(item.code).toBe("diabetes");
    expect(item.since).toMatchObject({ year: 2016, approx: true });
    expect(item.treatment).toEqual(["tablets"]); // insulin was not said
  });

  it("keeps the words when a year cannot be worked out, and marks hedges", () => {
    const out = verifyTurn(raw([{ label_en: "Asthma", quote: "dama", since_quote: "jab shaadi hui" }]), opts("shayad dama hai jab shaadi hui tab se"));
    const item = out.items[0] as ConditionItem;
    expect(item.since).toMatchObject({ year: null, words: "jab shaadi hui" });
    expect(item.unsure).toBe(true);
  });

  it("turns an answer with nothing backed into unclear, and spots emergencies", () => {
    expect(verifyTurn(raw([{ quote: "made up" }]), opts("kuch aur")).intent).toBe("unclear");
    expect(verifyTurn(raw([], "none"), opts("सीने में दर्द हो रहा है")).intent).toBe("urgent");
  });
});

describe("interview machine", () => {
  const start = (only: InterviewState["queue"][number] | null = null) =>
    startInterview({ bg: emptyBackground("p1", NOW), answerer: { by: "self", name: null }, only });

  it("asks who answers only when it is not obvious", () => {
    expect(defaultAnswerer(person(), "Rohan", true, NOW)).toEqual({ by: "self", name: null });
    expect(defaultAnswerer(person({ birthYear: 2020 }), "Rohan", false, NOW)).toEqual({ by: "family", name: "Rohan" });
    expect(defaultAnswerer(person(), "Rohan", false, NOW)).toBeNull();
    expect(startInterview({ bg: emptyBackground("p1", NOW), answerer: null, only: null }).phase.name).toBe("who");
  });

  it("carrying on later keeps whoever answered before", () => {
    const bg = emptyBackground("p1", NOW);
    const by = (b: "self" | "family", answerer: string | null, at: number) => ({ status: "none" as const, at, source: { by: b, answerer, via: "tap" as const, at } });
    expect(defaultAnswerer(person(), "Lakshmi", false, NOW, { ...bg, topics: { conditions: by("family", "Lakshmi", 1) } })).toEqual({ by: "family", name: "Lakshmi" });
    expect(defaultAnswerer(person(), "Lakshmi", false, NOW, { ...bg, topics: { conditions: by("family", "Lakshmi", 1), medicines: by("self", null, 2) } })).toEqual({ by: "self", name: null });
    // Items added from a paper or the sample say nothing about who is answering now.
    expect(defaultAnswerer(person(), "Lakshmi", false, NOW, { ...bg, topics: { conditions: { status: "answered", at: 1, source: { by: "self", answerer: null, via: "paper", at: 1 } } } })).toBeNull();
  });

  it("closes a topic on a plain No, with Undo", () => {
    let s = start();
    expect(s.phase).toMatchObject({ name: "ask", topic: "conditions", step: { kind: "gate" } });
    s = reduce(s, { type: "bare", answer: "no", via: "voice", at: NOW });
    expect(s.bg.topics.conditions?.status).toBe("none");
    expect(s.phase).toMatchObject({ name: "ask", topic: "medicines" });
    s = reduce(s, { type: "undoNo" });
    expect(s.bg.topics.conditions).toBeUndefined();
    expect(s.phase).toMatchObject({ name: "ask", topic: "conditions", step: { kind: "gate" } });
  });

  it("asks follow-ups, then reads back, then saves", () => {
    let s = start();
    const sugar = condition("diabetes", "Diabetes");
    s = reduce(s, { type: "items", items: [sugar], at: NOW });
    expect(s.phase).toMatchObject({ step: { kind: "followup", itemId: sugar.id, slot: "since" } });
    s = reduce(s, { type: "fill", itemId: sugar.id, patch: { since: { year: 2016, approx: true, childhood: false, words: "10 saal" } }, at: NOW });
    expect(s.phase).toMatchObject({ step: { kind: "followup", slot: "treatment" } });
    s = reduce(s, { type: "bare", answer: "unknown", via: "voice", at: NOW });
    expect(s.phase).toEqual({ name: "readback", topic: "conditions" });
    s = reduce(s, { type: "confirm", at: NOW });
    expect(s.bg.topics.conditions?.status).toBe("answered");
    expect(s.bg.items).toHaveLength(1);
    expect(s.phase).toMatchObject({ name: "ask", topic: "medicines" });
  });

  it("limits follow-ups and stops after two don't-knows", () => {
    let s = start();
    const items = ["diabetes", "hypertension", "thyroid"].map((c) => condition(c, c));
    s = reduce(s, { type: "items", items, at: NOW });
    s = reduce(s, { type: "bare", answer: "unknown", via: "voice", at: NOW });
    s = reduce(s, { type: "bare", answer: "unknown", via: "voice", at: NOW });
    expect(s.phase.name).toBe("readback");
  });

  it("keeps things said early for their own topic", () => {
    let s = start();
    const med: BackgroundItem = { ...condition("x", "Glycomet"), topic: "medicines", code: null, forWhat: null, salt: null } as unknown as BackgroundItem;
    s = reduce(s, { type: "items", items: [condition("diabetes", "Diabetes", { since: { year: 2012, approx: true, childhood: false, words: null }, treatment: ["tablets"] }), med], at: NOW });
    expect(s.phase).toEqual({ name: "readback", topic: "conditions" });
    s = reduce(s, { type: "confirm", at: NOW });
    // Medicines opens with "Any other?", Glycomet already noted.
    expect(s.phase).toMatchObject({ name: "ask", topic: "medicines", step: { kind: "more" } });
    expect(s.pending.medicines).toHaveLength(1);
    s = reduce(s, { type: "bare", answer: "no", via: "voice", at: NOW });
    expect(s.phase).toEqual({ name: "readback", topic: "medicines" });
  });

  it("supports remove with Undo on the read-back", () => {
    let s = start();
    const a = condition("diabetes", "Diabetes", { since: { year: 2012, approx: false, childhood: false, words: null }, treatment: ["tablets"] });
    s = reduce(s, { type: "items", items: [a], at: NOW });
    s = reduce(s, { type: "remove", itemId: a.id });
    expect(s.pending.conditions).toHaveLength(0);
    s = reduce(s, { type: "undoRemove" });
    expect(s.pending.conditions).toHaveLength(1);
  });

  it("saves a draft and resumes where it left off", () => {
    let s = start();
    s = reduce(s, { type: "bare", answer: "no", via: "tap", at: NOW });
    s = reduce(s, { type: "toggleChip", item: { ...condition("y", "Glycomet"), topic: "medicines", forWhat: null, salt: null } as unknown as BackgroundItem, at: NOW });
    const saved = snapshot(s, NOW);
    expect(saved.draft?.topic).toBe("medicines");
    expect(nextOpenTopic(saved)).toBe("medicines");
    expect(progress(saved)).toEqual({ done: 1, total: 6 });
    const back = startInterview({ bg: saved, answerer: { by: "self", name: null }, only: null });
    expect(back.phase).toMatchObject({ name: "ask", topic: "medicines", step: { kind: "more" } });
    expect(back.pending.medicines).toHaveLength(1);
  });

  it("goes through every topic to the review, then done, and quick ones save", () => {
    let s = start();
    for (let i = 0; i < 5; i++) s = reduce(s, { type: "bare", answer: "no", via: "tap", at: NOW });
    expect(s.phase.name).toBe("quick");
    s = reduce(s, { type: "quick", patch: { bloodGroup: "B+" } });
    s = reduce(s, { type: "quickDone", at: NOW });
    expect(s.phase.name).toBe("review");
    s = reduce(s, { type: "finish" });
    expect(s.phase.name).toBe("done");
    expect(s.bg.quick.bloodGroup).toBe("B+");
    expect(progress(s.bg)).toEqual({ done: 6, total: 6 });
  });

  it("skipping an answered topic keeps its answer", () => {
    let s = start("conditions");
    s = reduce(s, { type: "items", items: [condition("diabetes", "Diabetes", { since: { year: 2012, approx: false, childhood: false, words: null }, treatment: ["tablets"] })], at: NOW });
    s = reduce(s, { type: "confirm", at: NOW });
    expect(s.phase.name).toBe("review");
    let again = startInterview({ bg: s.bg, answerer: { by: "self", name: null }, only: "conditions" });
    expect(again.pending.conditions).toHaveLength(1);
    again = reduce(again, { type: "skipTopic", at: NOW });
    expect(again.bg.items).toHaveLength(1);
    expect(again.bg.topics.conditions?.status).toBe("answered");
  });

  it("pauses on an emergency and comes back", () => {
    let s = start();
    s = reduce(s, { type: "urgent" });
    expect(s.phase.name).toBe("urgent");
    s = reduce(s, { type: "resume" });
    expect(s.phase).toMatchObject({ name: "ask", topic: "conditions" });
  });

  it("asks pregnancy and habits only where they apply", () => {
    expect(asksPregnancy(person({ birthYear: 1995 }), { by: "self", name: null }, NOW)).toBe(true);
    expect(asksPregnancy(person(), { by: "self", name: null }, NOW)).toBe(false); // 64
    expect(asksPregnancy(person({ birthYear: 1995 }), { by: "family", name: "Rohan" }, NOW)).toBe(false);
    expect(asksHabits(person({ birthYear: 2016 }), { by: "self", name: null }, NOW)).toBe(false);
  });
});


describe("doctor card history", () => {
  it("shows the three allergy states", () => {
    expect(cardHistory(null, []).allergies).toEqual({ state: "notAsked", text: "Allergies: not asked" });
    const none = { ...emptyBackground("p1", NOW), topics: { allergies: { status: "none" as const, at: NOW } } };
    expect(cardHistory(none, []).allergies.text).toBe("No known allergies");
    expect(cardHistory(sampleBackground(NOW), []).allergies.text).toBe("Allergies: Sulfa drugs (rash)");
  });

  it("orders sections like a patient summary and says who said it", () => {
    const card = cardHistory(sampleBackground(NOW), []);
    expect(card.sections.map((s) => s.topic)).toEqual(["allergies", "conditions", "medicines", "procedures", "family", "habits"]);
    const diabetes = card.sections[1].lines[0];
    expect(diabetes).toMatchObject({ text: "Diabetes", detail: "since 2012 · tablets", source: "family said (Lakshmi Sharma)" });
    expect(card.sections[1].lines[1].detail).toContain("since about");
    expect(card.gaps).toEqual([]);
  });

  it("leaves out history medicines already under Taking now, by name or salt", () => {
    const card = cardHistory(sampleBackground(NOW), [{ name: "Metformin", salt: "Metformin" }]);
    const meds = card.sections.find((s) => s.topic === "medicines");
    expect(meds?.lines.map((l) => l.text)).toEqual(["Telma 40"]);
    expect(card.dedupedMedicines).toBe(1);
  });

  it("lists topics never asked", () => {
    const bg = { ...emptyBackground("p1", NOW), topics: { conditions: { status: "none" as const, at: NOW } } };
    expect(cardHistory(bg, []).gaps).toEqual(["medicines", "allergies", "procedures", "family", "habits"]);
  });
});

describe("interview machine: taps then No", () => {
  it("treats No after tapped chips as That's all, never dropping them", () => {
    let s = startInterview({ bg: emptyBackground("p1", NOW), answerer: { by: "self", name: null }, only: null });
    s = reduce(s, { type: "toggleChip", item: condition("diabetes", "Diabetes"), at: NOW });
    s = reduce(s, { type: "bare", answer: "no", via: "tap", at: NOW });
    expect(s.bg.topics.conditions).toBeUndefined();
    expect(s.phase).toMatchObject({ name: "ask", topic: "conditions", step: { kind: "followup", slot: "since" } });
  });
});


describe("bundled interview audio", () => {
  it("has a recording of every question in every language", () => {
    const files = (interviewAudio as { files: Record<string, string> }).files;
    for (const lang of LANGUAGES) {
      const s = strings(lang.code);
      for (const k of ["hx.q.conditions", "hx.qf.family", "hx.f.since", "hx.more", "say.hx.ack", "hx.question"] as const) {
        const file = files[`${lang.code}|${s[k]}`];
        expect(file, `${lang.code} ${k}`).toBeTruthy();
        expect(existsSync(`public${file}`)).toBe(true);
      }
    }
  });

  it("has every interview string in every language, placeholders intact", () => {
    for (const lang of LANGUAGES) {
      const s = strings(lang.code);
      for (const [k, v] of Object.entries(s)) {
        if (!k.startsWith("hx.") && !k.startsWith("say.hx.")) continue;
        const want = (v.match(/\{[a-z]+\}/g) ?? []).sort().join();
        expect((strings("en-IN")[k as keyof typeof s].match(/\{[a-z]+\}/g) ?? []).sort().join(), `${lang.code} ${k}`).toBe(want);
      }
    }
  });
});

describe("parseSince: number words in every language, and no guessed years", () => {
  const now = new Date("2026-12-12").getTime();
  it.each([
    ["பத்து வருஷமா", 2016],
    ["das saal se", 2016],
    ["পাঁচ বছর ধরে", 2021],
    ["పది సంవత్సరాలు", 2016],
    ["ଦଶ ବର୍ଷ", 2016],
    ["saal bhar se", 2025],
  ])("%s → about %i", (text, year) => {
    expect(parseSince(text, now)?.year).toBe(year);
  });
  it("keeps only the words when the number cannot be read", () => {
    const r = parseSince("bahut saal se", now);
    expect(r?.year).toBeNull();
    expect(r?.words).toBe("bahut saal se");
  });
});

describe("denied words", () => {
  it("reads only what was not denied", () => {
    expect(affirmedCodes("sugar nahi hai, bas BP hai thoda sa", CONDITIONS)).toEqual(["hypertension"]);
    expect(affirmedCodes("no sugar, no BP", CONDITIONS)).toEqual([]);
  });
  it("never saves a named illness as none", () => {
    const v = verifyTurn({ intent: "none", items: [] } as never, { transcript: "sugar nahi hai, bas BP hai", now: NOW, source: { ...self, via: "voice" as const }, newId: () => "x" });
    expect(v.intent).toBe("unclear");
    const plain = verifyTurn({ intent: "none", items: [] } as never, { transcript: "kuch nahi hai", now: NOW, source: { ...self, via: "voice" as const }, newId: () => "x" });
    expect(plain.intent).toBe("none");
  });
});

describe("spoken end of a list", () => {
  it.each(["bas itna hi", "that's all", "aur kuch nahi", "बस इतना ही", "அவ்வளவுதான்", "nothing else", "bas"])("%s ends the list", (s) => {
    expect(bareAnswer(s)).toBe("no");
  });
  it("still reads 'bas BP hai' as an answer", () => {
    expect(bareAnswer("bas BP hai")).toBeNull();
  });
});

describe("review at the end", () => {
  const noQuick: RawReview["quick"] = { blood_group: null, blood_group_quote: null };
  const raw = (over: Partial<RawReview>): RawReview => ({ intent: "change", remove: [], update: [], add: [], quick: noQuick, ...over });
  const list: ReviewListItem[] = [
    { id: "bp", topic: "conditions", labelEn: "High blood pressure", labelLocal: null, code: "hypertension" },
    { id: "dm", topic: "conditions", labelEn: "Diabetes", labelLocal: null, code: "diabetes" },
    { id: "telma", topic: "medicines", labelEn: "Telma 40", labelLocal: null, code: null },
  ];
  const input = (transcript: string) => ({ transcript, list, now: NOW, source: { ...self, via: "voice" as const }, newId: () => "new" });

  it("removes only listed items the words name", () => {
    const v = verifyReview(raw({ remove: [{ id: "bp", quote: "BP nahi hai" }, { id: "dm", quote: "BP nahi hai" }, { id: "ghost", quote: "BP nahi hai" }] }), input("BP nahi hai"));
    expect(v.remove).toEqual(["bp"]);
    expect(v.dropped).toBe(2);
    expect(namesItem("remove Telma 40", list[2])).toBe(true);
    expect(namesItem("Telma nahi leta", list[2])).toBe(true);
    const hindi = verifyReview(raw({ remove: [{ id: "telma", quote: "टेलमा नहीं लेता" }] }), input("टेलमा नहीं लेता"));
    expect(hindi.remove).toEqual(["telma"]);
    // A sentence in English letters must name the medicine itself.
    const wrong = verifyReview(raw({ remove: [{ id: "telma", quote: "I don't take Glycomet." }] }), input("I don't take Glycomet."));
    expect(wrong.remove).toEqual([]);
    expect(namesItem("Tel nahi", list[2])).toBe(false);
    expect(namesItem("blood test hua tha", list[0])).toBe(false);
  });

  it("reads a corrected year and treatment from the words, not the AI", () => {
    const v = verifyReview(
      raw({ update: [{ id: "dm", quote: "sugar 2010 se hai", detail_quote: "sugar 2010 se hai, insulin leta hoon" }] }),
      input("sugar 2010 se hai, insulin leta hoon"),
    );
    expect(v.update).toEqual([{ id: "dm", since: expect.objectContaining({ year: 2010 }), treatment: ["insulin"] }]);
    expect(v.intent).toBe("change");
  });

  it("drops quotes that were not said, and keeps a backed blood group", () => {
    const v = verifyReview(
      raw({ update: [{ id: "dm", quote: "sugar 2005 se", detail_quote: "2005 se" }], quick: { ...noQuick, blood_group: "B+", blood_group_quote: "B positive" } }),
      input("mera blood group B positive hai"),
    );
    expect(v.update).toEqual([]);
    expect(v.quick).toEqual({ bloodGroup: "B+" });
  });

  it("adds new things only when the words back them", () => {
    const v = verifyReview(
      raw({ add: [{ topic: "conditions", label_en: "High blood pressure", quote: "BP bhi hai 2015 se", detail_quote: "2015 se" }, { topic: "conditions", label_en: "Asthma", quote: "asthma hai", detail_quote: null }] }),
      input("BP bhi hai 2015 se"),
    );
    expect(v.add).toHaveLength(1);
    expect(v.add[0]).toMatchObject({ code: "hypertension", since: { year: 2015 } });
  });

  it("an emptied topic says not known, never none", () => {
    const bg = { ...emptyBackground("p1", NOW), topics: { conditions: { status: "answered" as const, at: NOW } }, items: [condition("diabetes", "Diabetes")] };
    const after = applyReview(bg, applyReviewChange(bg.items, { remove: [bg.items[0].id], update: [], add: [] }), bg.quick, self, NOW);
    expect(after.items).toEqual([]);
    expect(after.topics.conditions?.status).toBe("unknown");
  });

  it("asks a topic again from the review and comes back to it", () => {
    let s = startInterview({ bg: emptyBackground("p1", NOW), answerer: { by: "self", name: null }, only: null });
    for (let i = 0; i < 5; i++) s = reduce(s, { type: "bare", answer: "no", via: "tap", at: NOW });
    s = reduce(s, { type: "quickDone", at: NOW });
    expect(s.phase.name).toBe("review");
    s = reduce(s, { type: "reopen", topic: "allergies" });
    expect(s.phase).toMatchObject({ name: "ask", topic: "allergies", step: { kind: "gate" } });
    s = reduce(s, { type: "bare", answer: "no", via: "tap", at: NOW });
    expect(s.phase.name).toBe("review");
    s = reduce(s, { type: "reviewChange", items: [condition("thyroid", "Thyroid")], quick: {}, source: self, at: NOW });
    expect(s.bg.topics.conditions?.status).toBe("answered");
    s = reduce(s, { type: "reviewUndo" });
    expect(s.bg.items).toEqual([]);
    expect(s.bg.topics.conditions?.status).toBe("none");
  });
});
