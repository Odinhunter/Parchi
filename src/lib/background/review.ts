import { z } from "zod";
import { normalize, quoteFound } from "@/lib/evidence";
import type { Matcher } from "@/lib/medicine-resolve";
import { parseReactions, parseRelations, parseSince, parseTreatment } from "@/lib/interview/quick";
import { ALLERGENS, CONDITIONS, PROCEDURES, findCodes, type LexEntry } from "./lexicon";
import {
  BLOOD_GROUPS,
  ITEM_TOPICS,
  type BackgroundItem,
  type FamilyRelation,
  type ItemTopic,
  type Quick,
  type Reaction,
  type Since,
  type Source,
  type Treatment,
} from "./schema";
import { soundsUrgent, verifyTurn } from "./verify";

/**
 * The review at the end of the interview: one spoken change ("BP nahi hai,
 * sugar 2010 se hai, aur Telma bhi leta hoon") turned into removals, changes
 * and additions across every topic. Pure, so it is unit tested.
 *
 * The same rule as the rest of the interview: nothing is changed unless the
 * words back it.
 * - An item is removed or changed only if it was on the list sent, and the
 *   quoted words name it.
 * - Years, treatment, who in the family and what happened are read here from
 *   the quoted words, never taken from the AI.
 * - Anything new goes through the interview's own check (verifyTurn).
 */

export const REVIEW_INTENTS = ["change", "none", "unclear", "question", "urgent"] as const;
export type ReviewIntent = (typeof REVIEW_INTENTS)[number];

const quote = z.string().max(500).nullable();
// A field the AI left out or got wrong counts as "not said", instead of failing the whole change.
const loose = quote.catch(null);

/** What is on the review screen, as sent to the server: enough to name each item, nothing more. */
export const ReviewListItem = z.object({
  id: z.string().min(1).max(64),
  topic: z.enum(ITEM_TOPICS),
  labelEn: z.string().min(1).max(120),
  labelLocal: z.string().max(160).nullable(),
  code: z.string().max(40).nullable(),
});
export type ReviewListItem = z.infer<typeof ReviewListItem>;

export const RawReview = z.object({
  intent: z.enum(REVIEW_INTENTS).catch("unclear"),
  remove: z.array(z.object({ id: z.string().max(64), quote: loose })).max(30).catch([]),
  /** detail_quote: the words that say since when, the treatment, who, or what happened. */
  update: z.array(z.object({ id: z.string().max(64), quote: loose, detail_quote: loose })).max(30).catch([]),
  add: z
    .array(z.object({ topic: z.enum(ITEM_TOPICS), label_en: z.string().max(200), quote: loose, detail_quote: loose }))
    .max(12)
    .catch([]),
  // Only the blood group can be changed by voice: habits and pregnancy are tapped on their own screen.
  quick: z
    .object({ blood_group: z.enum(BLOOD_GROUPS).nullable().catch(null), blood_group_quote: loose })
    .catch({ blood_group: null, blood_group_quote: null }),
});
export type RawReview = z.infer<typeof RawReview>;

/** A change to one item; only the fields the words backed are present. */
export const ReviewPatch = z.object({
  id: z.string().max(64),
  since: z.custom<Since>().optional(),
  when: z.custom<Since>().optional(),
  treatment: z.array(z.custom<Treatment>()).optional(),
  relations: z.array(z.custom<FamilyRelation>()).optional(),
  reaction: z.array(z.custom<Reaction>()).optional(),
});
export type ReviewPatch = z.infer<typeof ReviewPatch>;

export interface VerifiedReview {
  intent: ReviewIntent;
  remove: string[];
  update: ReviewPatch[];
  add: BackgroundItem[];
  quick: Quick;
  /** Changes the AI listed that the words did not back, for logging counts only. */
  dropped: number;
}

const LISTS: Partial<Record<ItemTopic, readonly LexEntry[]>> = {
  conditions: CONDITIONS,
  family: CONDITIONS,
  allergies: ALLERGENS,
  procedures: PROCEDURES,
};

/**
 * True if the words name this item: its word-list code, its whole name as
 * shown, or for a medicine its brand ("Telma" for "Telma 40"), which is how
 * people say it.
 */
export function namesItem(words: string, item: ReviewListItem): boolean {
  const list = LISTS[item.topic];
  if (item.code && list && findCodes(words, list).includes(item.code)) return true;
  const said = ` ${normalize(words)} `;
  const names = [item.labelEn, item.labelLocal ?? ""];
  if (item.topic === "medicines") {
    const brand = normalize(item.labelEn).split(" ")[0] ?? "";
    if (brand.length >= 3 && !/^\d+$/.test(brand)) names.push(brand);
  }
  return names.some((name) => {
    const n = normalize(name);
    return n.length >= 2 && said.includes(` ${n} `);
  });
}

/** Blood group words: "B positive", "O negative", "AB+". */
function backsBloodGroup(words: string, group: string): boolean {
  if (group === "unknown") return true;
  const letters = group.replace(/[+-]/, "").toLowerCase();
  const sign = group.endsWith("+") ? ["positive", "+", "pos", "पॉजिटिव", "पोजिटिव"] : ["negative", "-", "neg", "नेगेटिव"];
  const raw = words.toLowerCase();
  const norm = ` ${normalize(words)} `;
  return norm.includes(` ${letters} `) || raw.includes(group.toLowerCase()) ? sign.some((s) => raw.includes(s)) : false;
}

export function verifyReview(
  raw: RawReview,
  input: { transcript: string; list: readonly ReviewListItem[]; now: number; source: Source; newId: () => string; match?: Matcher },
): VerifiedReview {
  const { transcript, list, now } = input;
  const found = (q: string | null | undefined): q is string => quoteFound(q, [transcript]);
  const byId = new Map(list.map((i) => [i.id, i]));
  let dropped = 0;

  const remove: string[] = [];
  for (const r of raw.remove) {
    const item = byId.get(r.id);
    // A medicine is kept in English letters, so a name said in another script cannot be matched
    // letter for letter; its removal is shown on screen with Undo.
    const otherScript = item?.topic === "medicines" && !!r.quote && !/[A-Za-z]/.test(r.quote);
    if (item && found(r.quote) && (namesItem(r.quote, item) || otherScript) && !remove.includes(item.id)) remove.push(item.id);
    else dropped += 1;
  }

  const update: ReviewPatch[] = [];
  for (const u of raw.update) {
    const item = byId.get(u.id);
    if (!item || remove.includes(item.id) || !found(u.quote) || !namesItem(u.quote, item)) {
      dropped += 1;
      continue;
    }
    const patch: ReviewPatch = { id: item.id };
    // The details are read in code from the quoted words, never taken from the AI.
    const detail = found(u.detail_quote) ? u.detail_quote : null;
    if (detail) {
      const since = parseSince(detail, now);
      if (since && item.topic === "conditions") patch.since = since;
      if (since && item.topic === "procedures") patch.when = since;
      const tr = item.topic === "conditions" ? parseTreatment(detail) : [];
      if (tr.length) patch.treatment = tr;
      const rel = item.topic === "family" ? parseRelations(detail) : [];
      if (rel.length) patch.relations = rel;
      const re = item.topic === "allergies" ? parseReactions(detail) : [];
      if (re.length) patch.reaction = re;
    }
    if (Object.keys(patch).length > 1) update.push(patch);
    else dropped += 1;
  }

  // New things go through the interview's own check, in its shape; what is not in the words stays empty.
  const asTurn = raw.add.map((a) => ({
    topic: a.topic,
    label_en: a.label_en,
    label_local: null,
    quote: a.quote,
    since_quote: a.detail_quote,
    treatment: parseTreatment([a.quote ?? "", a.detail_quote ?? ""].join(" ")),
    relation_quote: a.detail_quote,
    category: null,
    reaction_quote: a.detail_quote,
    kind: null,
    for_what_en: null,
  }));
  const added = verifyTurn({ intent: "answer", items: asTurn }, { transcript, now, source: input.source, newId: input.newId, match: input.match });
  dropped += added.dropped;

  const q = raw.quick;
  const quick: Quick = {};
  if (q.blood_group && found(q.blood_group_quote) && backsBloodGroup(q.blood_group_quote, q.blood_group)) quick.bloodGroup = q.blood_group;

  const changed = remove.length + update.length + added.items.length + Object.keys(quick).length > 0;
  let intent: ReviewIntent = raw.intent;
  if (soundsUrgent(transcript)) intent = "urgent";
  else if (changed) intent = "change";
  else if (intent === "change") intent = "unclear";
  return { intent, remove, update, add: added.items, quick, dropped };
}

/** Same thing said twice: the same word-list code, or the same English name. */
const same = (a: BackgroundItem, b: BackgroundItem) =>
  a.topic === b.topic && (a.code && b.code ? a.code === b.code : a.labelEn.trim().toLowerCase() === b.labelEn.trim().toLowerCase());

/** The list after a checked change: removals, then changes, then anything new that is not already there. */
export function applyReviewChange(items: readonly BackgroundItem[], change: Pick<VerifiedReview, "remove" | "update" | "add">): BackgroundItem[] {
  const kept = items
    .filter((i) => !change.remove.includes(i.id))
    .map((i) => {
      const p = change.update.find((u) => u.id === i.id);
      if (!p) return i;
      const { id: _id, ...fields } = p;
      void _id;
      return { ...i, ...fields, topic: i.topic } as BackgroundItem;
    });
  const fresh = change.add.filter((a, n) => !kept.some((k) => same(k, a)) && !change.add.slice(0, n).some((b) => same(b, a)));
  return [...kept, ...fresh];
}
