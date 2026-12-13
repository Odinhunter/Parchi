import { personAge, type Person } from "@/lib/people";
import {
  ITEM_TOPICS,
  TOPICS,
  type Background,
  type BackgroundItem,
  type ItemTopic,
  type Quick,
  type Source,
  type Topic,
  type TopicStatus,
} from "@/lib/background/schema";
import type { Bare } from "./quick";

/**
 * The health-history interview as a pure state machine: every tap, spoken
 * answer and AI reply becomes an event, and this decides what is asked next.
 * It runs on the phone, so the conversation keeps moving with no network
 * (chips work offline) and every rule is unit tested.
 *
 * Rules, in short:
 * - Each topic opens with one yes/no question, so "No" ends it in one turn
 *   (saved at once, with Undo).
 * - Whatever is noted is read back before it is saved ("Is this right?").
 * - Follow-ups ("Since when?", "Who?") are limited: each slot is asked once,
 *   at most 4 per topic, and they stop after two "don't know"s in a row.
 * - Something said early for a later topic ("sugar hai, Glycomet leta hoon")
 *   is kept for that topic, which then opens with "You said Glycomet. Any other?".
 * - It never moves on by itself after silence: it asks again once, then
 *   points at the buttons.
 * - At the end, everything said is shown on one review screen, where any of
 *   it can be changed by voice, removed, or asked again, before "done".
 */

export type Slot = "since" | "treatment" | "reaction" | "when" | "relations";
export type Step = { kind: "gate" } | { kind: "more" } | { kind: "followup"; itemId: string; slot: Slot };
export type Answerer = { by: "self" | "family"; name: string | null };
export type Notice = "unclear" | "question" | "noSpeech" | "failed" | null;

export type Phase =
  | { name: "who" }
  | { name: "ask"; topic: ItemTopic; step: Step }
  | { name: "readback"; topic: ItemTopic }
  | { name: "quick" }
  | { name: "review" }
  | { name: "urgent"; back: Phase }
  | { name: "done" };

export interface InterviewState {
  phase: Phase;
  /** Topics still to go, in order (the current one first). */
  queue: Topic[];
  /** Only one topic was opened from the hub: finish after it. */
  single: boolean;
  answerer: Answerer | null;
  bg: Background;
  /** Noted but not yet confirmed, per topic. */
  pending: Record<ItemTopic, BackgroundItem[]>;
  /** Follow-ups already asked, as "itemId:slot", so nothing is asked twice. */
  asked: string[];
  topicFollowups: number;
  unknownStreak: number;
  /** How many times this question was asked again (silence or unclear). */
  reasks: number;
  notice: Notice;
  /** The last item removed on the read-back, for Undo. */
  removed: { item: BackgroundItem; index: number } | null;
  /** The last topic closed by a plain "No", for Undo. */
  undo: { topic: Topic; prev: Background["topics"][Topic]; queue: Topic[] } | null;
  /** The record before the last change on the review screen, for Undo. */
  reviewUndo: Background | null;
}

export type Event =
  | { type: "who"; answerer: Answerer; at: number }
  | { type: "bare"; answer: Bare; via: Source["via"]; at: number }
  | { type: "items"; items: BackgroundItem[]; at: number }
  | { type: "toggleChip"; item: BackgroundItem; at: number }
  | { type: "fill"; itemId: string; patch: Partial<BackgroundItem>; at: number }
  | { type: "next"; at: number }
  | { type: "confirm"; at: number }
  | { type: "remove"; itemId: string }
  | { type: "undoRemove" }
  | { type: "replacePending"; topic: ItemTopic; items: BackgroundItem[] }
  | { type: "addMore" }
  | { type: "unclear"; notice: Exclude<Notice, null> }
  | { type: "skipTopic"; at: number }
  | { type: "undoNo" }
  | { type: "urgent" }
  | { type: "resume" }
  | { type: "quick"; patch: Quick }
  | { type: "quickDone"; at: number }
  | { type: "reviewChange"; items: BackgroundItem[]; quick: Quick; source: Source; at: number }
  | { type: "reviewRemove"; itemId: string; at: number }
  | { type: "reviewUndo" }
  | { type: "reopen"; topic: Topic }
  | { type: "finish" };

export const FOLLOWUPS_PER_TOPIC = 4;

const emptyPending = (): Record<ItemTopic, BackgroundItem[]> => ({
  conditions: [],
  medicines: [],
  allergies: [],
  procedures: [],
  family: [],
});

const isItemTopic = (t: Topic): t is ItemTopic => (ITEM_TOPICS as readonly string[]).includes(t);

export function isChild(person: Person, now: number): boolean {
  const age = personAge(person, now);
  return age !== null && age < 14;
}

/**
 * Who answers is asked only when it is not obvious: a child always has a
 * family member answering, and an interview carried on later keeps whoever
 * answered before (from the latest answered topic), instead of asking again.
 */
export function defaultAnswerer(person: Person, ownerName: string | null, isOwner: boolean, now: number, bg: Background | null = null): Answerer | null {
  if (isOwner) return { by: "self", name: null };
  if (isChild(person, now)) return { by: "family", name: ownerName };
  const last = Object.values(bg?.topics ?? {})
    .filter((s) => s?.source && s.source.via !== "sample" && s.source.via !== "paper")
    .sort((a, b) => (b?.at ?? 0) - (a?.at ?? 0))[0]?.source;
  if (last) return last.by === "self" ? { by: "self", name: null } : { by: "family", name: last.answerer ?? ownerName };
  return null;
}

/** The pregnancy question applies to women of 15 to 50 answering for themselves. */
export function asksPregnancy(person: Person, answerer: Answerer | null, now: number): boolean {
  const age = personAge(person, now);
  return person.sex === "F" && answerer?.by === "self" && (age === null || (age >= 15 && age <= 50));
}

/** Tobacco and alcohol are asked of adults answering for themselves. */
export function asksHabits(person: Person, answerer: Answerer | null, now: number): boolean {
  const age = personAge(person, now);
  return answerer?.by === "self" && (age === null || age >= 15);
}

/** Every topic applies to everyone; the Quick ones screen shows fewer questions where it should. */
export const topicsFor = (): Topic[] => [...TOPICS];

/** How many topics have an answer of any kind, out of how many. */
export function progress(bg: Background | null): { done: number; total: number } {
  const total = TOPICS.length;
  const done = TOPICS.filter((t) => bg?.topics[t]).length;
  return { done, total };
}

/** The first topic without an answer, for "Continue: Allergies". */
export function nextOpenTopic(bg: Background | null): Topic | null {
  if (bg?.draft) return bg.draft.topic;
  return TOPICS.find((t) => !bg?.topics[t]) ?? null;
}

export function startInterview(input: {
  bg: Background;
  answerer: Answerer | null;
  /** Just this topic (from the hub), or null for every topic not yet answered. */
  only: Topic | null;
}): InterviewState {
  const { bg, only } = input;
  const queue = only ? [only] : TOPICS.filter((t) => !bg.topics[t] || bg.draft?.topic === t);
  const pending = emptyPending();
  // Opening an answered topic again from the hub: what was saved is noted already, ready to change.
  if (only && isItemTopic(only)) pending[only] = bg.items.filter((i) => i.topic === only);
  // A draft left part-way comes back as it was.
  if (bg.draft) {
    // Each item goes back under its own topic (things said early for later topics included).
    for (const item of bg.draft.pending) pending[item.topic] = [...pending[item.topic], item];
    if (!only && queue.includes(bg.draft.topic) && queue[0] !== bg.draft.topic) {
      queue.splice(queue.indexOf(bg.draft.topic), 1);
      queue.unshift(bg.draft.topic);
    }
  }
  const base: InterviewState = {
    phase: { name: "who" },
    queue: queue.length ? queue : [...TOPICS],
    single: !!only,
    answerer: input.answerer,
    bg,
    pending,
    asked: [],
    topicFollowups: 0,
    unknownStreak: 0,
    reasks: 0,
    notice: null,
    removed: null,
    undo: null,
    reviewUndo: null,
  };
  return input.answerer ? enterTopic(base) : base;
}

/** Opens the topic at the head of the queue. */
function enterTopic(s: InterviewState): InterviewState {
  const topic = s.queue[0];
  const fresh = { ...s, asked: [], topicFollowups: 0, unknownStreak: 0, reasks: 0, notice: null, removed: null };
  // Every topic asked: everything said is shown once more, to change anything before it is done.
  if (!topic) return { ...fresh, phase: { name: "review" } };
  if (topic === "habits") return { ...fresh, phase: { name: "quick" } };
  // Something already noted for this topic (said earlier, or left in a draft): "Any other?".
  const step: Step = s.pending[topic].length > 0 ? { kind: "more" } : { kind: "gate" };
  return { ...fresh, phase: { name: "ask", topic, step } };
}

/** Closes the current topic with a status and moves on. */
function closeTopic(s: InterviewState, topic: Topic, status: TopicStatus, at: number, keepUndo = false): InterviewState {
  const source = sourceFor(s.answerer, "tap", at);
  const items = isItemTopic(topic) ? s.pending[topic] : [];
  // What is confirmed now replaces what was saved for this topic before.
  const others = s.bg.items.filter((i) => i.topic !== topic);
  const bg: Background = {
    ...s.bg,
    topics: { ...s.bg.topics, [topic]: { status, at, source } },
    items: [...others, ...items].slice(0, 200),
    draft: null,
    updatedAt: at,
  };
  const pending = isItemTopic(topic) ? { ...s.pending, [topic]: [] } : s.pending;
  const prev = s.bg.topics[topic];
  const queue = s.queue.filter((t) => t !== topic);
  const next: InterviewState = { ...s, bg, pending, queue: s.single ? [] : queue, undo: keepUndo ? { topic, prev, queue: s.queue } : null };
  return enterTopic(next);
}

export function sourceFor(answerer: Answerer | null, via: Source["via"], at: number): Source {
  return { by: answerer?.by ?? "self", answerer: answerer?.by === "family" ? answerer.name : null, via, at };
}

/** The follow-ups an item still needs, in the order they are asked. */
export function slotsFor(item: BackgroundItem): Slot[] {
  switch (item.topic) {
    case "conditions":
      return [...(item.since ? [] : (["since"] as const)), ...(item.treatment.length ? [] : (["treatment"] as const))];
    case "allergies":
      return item.reaction.length ? [] : ["reaction"];
    case "procedures":
      return item.when ? [] : ["when"];
    case "family":
      return item.relations.length ? [] : ["relations"];
    case "medicines":
      return [];
  }
}

/** The next follow-up to ask in this topic, or the read-back when there is none. */
function afterNoting(s: InterviewState, topic: ItemTopic): InterviewState {
  const reset = { ...s, reasks: 0, notice: null as Notice };
  if (reset.topicFollowups < FOLLOWUPS_PER_TOPIC && reset.unknownStreak < 2) {
    for (const item of reset.pending[topic]) {
      const slot = slotsFor(item).find((sl) => !reset.asked.includes(`${item.id}:${sl}`));
      if (slot) {
        return {
          ...reset,
          asked: [...reset.asked, `${item.id}:${slot}`],
          topicFollowups: reset.topicFollowups + 1,
          phase: { name: "ask", topic, step: { kind: "followup", itemId: item.id, slot } },
        };
      }
    }
  }
  if (reset.pending[topic].length === 0) return reset;
  return { ...reset, phase: { name: "readback", topic } };
}

/** Puts items under their own topics (cross-topic capture); a repeat of something already noted is dropped. */
function addPending(s: InterviewState, items: readonly BackgroundItem[]): InterviewState {
  const pending = { ...s.pending };
  for (const item of items) {
    const list = pending[item.topic];
    const saved = s.bg.items.filter((i) => i.topic === item.topic);
    const dup = [...list, ...saved].some((p) => sameThing(p, item));
    if (!dup) pending[item.topic] = [...list, item];
  }
  return { ...s, pending };
}

export function sameThing(a: BackgroundItem, b: BackgroundItem): boolean {
  if (a.topic !== b.topic) return false;
  if (a.code && b.code) return a.code === b.code;
  return a.labelEn.trim().toLowerCase() === b.labelEn.trim().toLowerCase();
}

export function reduce(s: InterviewState, e: Event): InterviewState {
  const phase = s.phase;
  switch (e.type) {
    case "who":
      return enterTopic({ ...s, answerer: e.answerer });

    case "bare": {
      if (phase.name !== "ask") return s;
      const { topic, step } = phase;
      if (e.answer === "stop") return s; // The screen pauses and saves; nothing changes here.
      if (step.kind === "gate") {
        // Items already tapped: a "no" now means "that's all", never "none".
        if (s.pending[topic].length > 0 && e.answer !== "yes") return afterNoting(s, topic);
        if (e.answer === "no") return closeTopic(s, topic, "none", e.at, true);
        if (e.answer === "unknown") return closeTopic(s, topic, "unknown", e.at);
        if (e.answer === "declined") return closeTopic(s, topic, "declined", e.at);
        // A bare "yes": ask which.
        return { ...s, reasks: 0, notice: null, phase: { name: "ask", topic, step: { kind: "more" } } };
      }
      if (step.kind === "more") {
        if (e.answer === "yes") return { ...s, reasks: 0, notice: null };
        // "No more", "don't know": go on with what is noted, or close the topic if nothing is.
        if (s.pending[topic].length > 0) return afterNoting(s, topic);
        return closeTopic(s, topic, e.answer === "no" ? "none" : e.answer === "declined" ? "declined" : "unknown", e.at);
      }
      // A follow-up answered "don't know" or skipped: move on; two in a row end the follow-ups.
      const streak = e.answer === "unknown" || e.answer === "declined" ? s.unknownStreak + 1 : 0;
      if (step.slot === "treatment" && e.answer === "no") {
        return afterNoting(patchItem({ ...s, unknownStreak: 0 }, step.itemId, { treatment: ["none"] }), topic);
      }
      return afterNoting({ ...s, unknownStreak: streak }, topic);
    }

    case "items": {
      if (phase.name !== "ask" && phase.name !== "readback") return s;
      const topic = phase.topic;
      const withItems = addPending(s, e.items);
      const here = withItems.pending[topic].length > s.pending[topic].length;
      if (!here && phase.name === "ask" && phase.step.kind !== "followup") {
        // Everything said belongs to later topics: keep it for them, and still ask this one.
        return { ...withItems, notice: null, reasks: 0 };
      }
      return afterNoting({ ...withItems, unknownStreak: 0 }, topic);
    }

    case "toggleChip": {
      const topic = e.item.topic;
      const list = s.pending[topic];
      const existing = list.find((p) => sameThing(p, e.item));
      const pending = { ...s.pending, [topic]: existing ? list.filter((p) => p.id !== existing.id) : [...list, e.item] };
      return { ...s, pending, notice: null };
    }

    case "fill": {
      if (phase.name !== "ask" || phase.step.kind !== "followup") return s;
      return afterNoting(patchItem({ ...s, unknownStreak: 0 }, e.itemId, e.patch), phase.topic);
    }

    case "next": {
      // "That's all" on a question: follow-ups for what was tapped, then the read-back.
      if (phase.name !== "ask") return s;
      if (phase.step.kind === "followup") return afterNoting(s, phase.topic);
      if (s.pending[phase.topic].length === 0) return s;
      return afterNoting(s, phase.topic);
    }

    case "confirm": {
      if (phase.name !== "readback") return s;
      const topic = phase.topic;
      return closeTopic(s, topic, s.pending[topic].length ? "answered" : "none", e.at);
    }

    case "remove": {
      if (phase.name !== "readback") return s;
      const list = s.pending[phase.topic];
      const index = list.findIndex((i) => i.id === e.itemId);
      if (index < 0) return s;
      return { ...s, pending: { ...s.pending, [phase.topic]: list.filter((i) => i.id !== e.itemId) }, removed: { item: list[index], index } };
    }

    case "undoRemove": {
      if (!s.removed) return s;
      const topic = s.removed.item.topic;
      const list = [...s.pending[topic]];
      list.splice(s.removed.index, 0, s.removed.item);
      return { ...s, pending: { ...s.pending, [topic]: list }, removed: null };
    }

    case "replacePending": {
      // A spoken correction on the read-back, already checked against what was said.
      return { ...s, pending: { ...s.pending, [e.topic]: e.items }, removed: null, notice: null };
    }

    case "addMore": {
      if (phase.name !== "readback") return s;
      return { ...s, reasks: 0, notice: null, phase: { name: "ask", topic: phase.topic, step: { kind: "more" } } };
    }

    case "unclear":
      return { ...s, notice: e.notice, reasks: s.reasks + 1 };

    case "skipTopic": {
      if (phase.name === "ask" || phase.name === "readback") {
        const topic = phase.topic;
        const cleared = { ...s, pending: { ...s.pending, [topic]: [] } };
        // A topic answered before keeps its old answer; skipping only moves on.
        if (s.bg.topics[topic]) return enterTopic({ ...cleared, queue: s.single ? [] : s.queue.filter((t) => t !== topic) });
        // Otherwise nothing noted is kept: it was not confirmed.
        return closeTopic(cleared, topic, "skipped", e.at);
      }
      if (phase.name === "quick") return closeTopic(s, "habits", "skipped", e.at);
      return s;
    }

    case "undoNo": {
      if (!s.undo) return s;
      const { topic, prev, queue } = s.undo;
      const topics = { ...s.bg.topics };
      if (prev) topics[topic] = prev;
      else delete topics[topic];
      const bg = { ...s.bg, topics };
      if (!isItemTopic(topic)) return { ...s, bg, undo: null, queue, phase: { name: "quick" } };
      return { ...s, bg, undo: null, queue, reasks: 0, notice: null, phase: { name: "ask", topic, step: { kind: "gate" } } };
    }

    case "urgent":
      return phase.name === "urgent" ? s : { ...s, phase: { name: "urgent", back: phase } };

    case "resume":
      return phase.name === "urgent" ? { ...s, phase: phase.back } : s;

    case "quick":
      return { ...s, bg: { ...s.bg, quick: { ...s.bg.quick, ...e.patch } } };

    case "quickDone": {
      if (phase.name !== "quick") return s;
      return closeTopic(s, "habits", "answered", e.at);
    }

    case "reviewChange": {
      if (phase.name !== "review") return s;
      return { ...s, notice: null, reviewUndo: s.bg, bg: applyReview(s.bg, e.items, e.quick, e.source, e.at) };
    }

    case "reviewRemove": {
      if (phase.name !== "review") return s;
      const items = s.bg.items.filter((i) => i.id !== e.itemId);
      if (items.length === s.bg.items.length) return s;
      const source = s.bg.items.find((i) => i.id === e.itemId)?.source ?? sourceFor(s.answerer, "tap", e.at);
      return { ...s, reviewUndo: s.bg, bg: applyReview(s.bg, items, s.bg.quick, { ...source, via: "tap", at: e.at }, e.at) };
    }

    case "reviewUndo":
      return phase.name === "review" && s.reviewUndo ? { ...s, bg: s.reviewUndo, reviewUndo: null } : s;

    case "reopen": {
      // Ask one topic again from the review; when it closes, the review comes back.
      if (phase.name !== "review") return s;
      const pending = isItemTopic(e.topic) ? { ...s.pending, [e.topic]: s.bg.items.filter((i) => i.topic === e.topic) } : s.pending;
      return enterTopic({ ...s, pending, queue: [e.topic], single: true, reviewUndo: null, undo: null });
    }

    case "finish":
      return phase.name === "review" ? { ...s, phase: { name: "done" }, reviewUndo: null } : s;
  }
}

/**
 * The record after a change on the review screen. A topic that now holds
 * something is "answered"; one emptied by the change says "not known", never
 * "none", because taking an item off is not the same as saying there is none.
 */
export function applyReview(bg: Background, items: BackgroundItem[], quick: Quick, source: Source, at: number): Background {
  const topics = { ...bg.topics };
  for (const t of ITEM_TOPICS) {
    const before = bg.items.filter((i) => i.topic === t);
    const after = items.filter((i) => i.topic === t);
    const same = before.length === after.length && before.every((b, n) => b === after[n]);
    if (same) continue;
    if (after.length) topics[t] = { status: "answered", at, source };
    else if (topics[t]?.status === "answered") topics[t] = { status: "unknown", at, source };
  }
  const quickChanged = (Object.keys(quick) as (keyof Quick)[]).some((k) => quick[k] !== bg.quick[k]);
  if (quickChanged && !topics.habits) topics.habits = { status: "answered", at, source };
  return { ...bg, topics, items: items.slice(0, 200), quick, draft: null, updatedAt: at };
}

function patchItem(s: InterviewState, itemId: string, patch: Partial<BackgroundItem>): InterviewState {
  const pending = { ...s.pending };
  for (const topic of ITEM_TOPICS) {
    pending[topic] = pending[topic].map((i) => (i.id === itemId ? ({ ...i, ...patch, topic: i.topic } as BackgroundItem) : i));
  }
  return { ...s, pending };
}

/** What to keep if the interview is closed now: the record, plus anything noted but not confirmed as a draft. */
export function snapshot(s: InterviewState, at: number): Background {
  const phase = s.phase.name === "urgent" ? s.phase.back : s.phase;
  const topic = phase.name === "ask" || phase.name === "readback" ? phase.topic : null;
  const pending = topic ? s.pending[topic] : [];
  // Items said for later topics are kept in the draft too, so nothing said is lost.
  const carried = ITEM_TOPICS.filter((t) => t !== topic).flatMap((t) => s.pending[t]);
  const all = [...pending, ...carried];
  return {
    ...s.bg,
    // Only something actually noted makes a draft; an untouched question leaves nothing behind.
    draft: all.length ? { topic: topic ?? all[0].topic, pending: all.slice(0, 40), at } : null,
    updatedAt: at,
  };
}

/** The item a follow-up is about. */
export function followupItem(s: InterviewState): BackgroundItem | null {
  if (s.phase.name !== "ask" || s.phase.step.kind !== "followup") return null;
  const id = s.phase.step.itemId;
  return s.pending[s.phase.topic].find((i) => i.id === id) ?? null;
}
