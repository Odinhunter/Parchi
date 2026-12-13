import "server-only";
import { languageInfo, type LanguageCode } from "@/lib/languages";
import { BLOOD_GROUPS, ITEM_TOPICS, type Source } from "@/lib/background/schema";
import { RawReview, REVIEW_INTENTS, verifyReview, type ReviewListItem, type VerifiedReview } from "@/lib/background/review";
import { nullableString } from "./ai-shapes";
import { matchFromList } from "./catalogue";
import { chatJson, SarvamError } from "./sarvam";

/**
 * Reads one spoken change on the interview's review screen: which listed
 * items to take off, which to change (since when, treatment, who, what
 * happened), what to add, and any blood group or habit said. Every change is
 * then checked against the words (src/lib/background/review.ts).
 */

const enumOrNull = (values: readonly string[]) => ({ type: ["string", "null"], enum: [...values, null] });

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["intent", "remove", "update", "add", "quick"],
  properties: {
    intent: { type: "string", enum: [...REVIEW_INTENTS] },
    remove: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["id", "quote"], properties: { id: { type: "string" }, quote: nullableString } },
    },
    update: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "quote", "detail_quote"],
        properties: { id: { type: "string" }, quote: nullableString, detail_quote: nullableString },
      },
    },
    add: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["topic", "label_en", "quote", "detail_quote"],
        properties: { topic: { type: "string", enum: [...ITEM_TOPICS] }, label_en: { type: "string" }, quote: nullableString, detail_quote: nullableString },
      },
    },
    quick: {
      type: "object",
      additionalProperties: false,
      required: ["blood_group", "blood_group_quote"],
      properties: { blood_group: enumOrNull(BLOOD_GROUPS), blood_group_quote: nullableString },
    },
  },
};

function systemPrompt(language: LanguageCode, family: boolean, list: readonly ReviewListItem[]): string {
  const lang = languageInfo(language).name;
  const lines = list.map((i) => `- id ${i.id} | ${i.topic} | ${i.labelEn}${i.labelLocal ? ` (${i.labelLocal})` : ""}`).join("\n");
  return [
    `A health-history interview in India has ended. The person is looking at everything noted and says what to change. They may speak ${lang}, English or a mix.`,
    family ? "A family member is speaking about the patient." : "The patient is speaking about themselves.",
    "What is noted now:",
    lines || "- (nothing)",
    "Return:",
    "- remove: items from the list they say are wrong or not true ('BP nahi hai', 'remove Telma'). id from the list; quote: their exact words that name it.",
    "- update: items from the list where they add or correct since when, the treatment (tablets, insulin, inhaler or nothing), who in the family, or what happened. quote: their exact words that name the item; detail_quote: their exact words with the new detail ('2010 se', 'insulin leta hoon', 'papa ko').",
    "- Treatment said for a listed illness ('sugar ke liye insulin leta hoon') is an update of that illness, as well as an add of the medicine if one is named.",
    "- add: new things the patient HAS or HAD. topic: conditions (long-term illness), medicines (taken every day), allergies (medicine or food that caused a reaction), procedures (operation or overnight hospital stay), family (illness in parents, brothers, sisters, grandparents). label_en: a short English name a doctor would write; medicines as said, in English letters. quote: their exact words naming it; detail_quote: their exact words saying since when, who, or what happened, else null.",
    "- A renamed or corrected medicine ('Telma 80, not 40') is a remove of the old one plus an add of the new one.",
    "- quick: the blood group only if they say it, with its exact quote; else null.",
    "- intent: change if they asked for any change; none if they say it is all correct; question for a health question; urgent for an emergency happening now; unclear otherwise.",
    "Every quote must be copied character for character from what they said, in its own script. Never use an id that is not in the list. Never calculate a year. Do not guess. Do not give advice.",
  ].join("\n");
}

export async function readReview(
  key: string,
  input: { transcript: string; language: LanguageCode; source: Source; list: readonly ReviewListItem[] },
): Promise<VerifiedReview> {
  // The model is shown short ids ("i1", "i2"): it miscopies long ones, which would drop the change.
  const short = input.list.map((item, n) => ({ ...item, id: `i${n + 1}` }));
  const back = new Map(short.map((item, n) => [item.id, input.list[n].id]));
  const raw = await chatJson(
    key,
    [
      { role: "system", content: systemPrompt(input.language, input.source.by === "family", short) },
      { role: "user", content: `What they said: ${input.transcript}` },
    ],
    "health_history_review",
    REVIEW_SCHEMA,
    3000,
  );
  const parsed = RawReview.safeParse(raw);
  if (!parsed.success) throw new SarvamError("upstream", 200);
  const result = verifyReview(parsed.data, {
    transcript: input.transcript,
    list: short,
    now: Date.now(),
    source: input.source,
    newId: () => crypto.randomUUID(),
    match: matchFromList,
  });
  const real = (id: string) => back.get(id) ?? id;
  return { ...result, remove: result.remove.map(real), update: result.update.map((u) => ({ ...u, id: real(u.id) })) };
}
