"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { t, type StringKey } from "@/i18n";
import { player } from "@/lib/audio/player";
import { NeedsTapError, Recorder, recordingSupported } from "@/lib/audio/recorder";
import { CONDITION_CHIPS, FAMILY_CHIPS } from "@/lib/background/lexicon";
import { BLOOD_GROUPS, ITEM_TOPICS, TOPICS, type Background, type BackgroundItem, type ItemTopic, type Source, type Topic } from "@/lib/background/schema";
import { applyReviewChange, type ReviewListItem } from "@/lib/background/review";
import { interviewReview, interviewTurn, transcribeAnswer, type ReviewResult } from "@/lib/client/api";
import {
  asksHabits,
  asksPregnancy,
  followupItem,
  reduce,
  snapshot,
  sourceFor,
  startInterview,
  type Answerer,
  type InterviewState,
  type Slot,
  type Step,
} from "@/lib/interview/machine";
import { bareAnswer, negatedNear, parseReactions, parseRelations, parseSince, parseTreatment } from "@/lib/interview/quick";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import type { Person } from "@/lib/people";
import appStyles from "../app.module.css";
import type { Meter } from "../meter";
import { both, Icon, type IconName } from "../ui";
import { useSpeech } from "../useSpeech";
import { SpeakControl, type Mic } from "./SpeakControl";
import { allergyChip, chipSince, conditionChip, itemDetail, itemLabel, localItems, procedureChip } from "./items";
import styles from "./interview.module.css";
import { newKin, type KinLine } from "@/lib/background/kin";

/**
 * The health-history interview, one question at a time, by voice first and
 * by tapping or typing whenever voice is not possible. What to ask next is
 * decided on the phone (src/lib/interview/machine.ts); the server only turns
 * speech into words and words into checked items. Everything is saved after
 * every change, so closing at any point loses nothing.
 */

/** The clock, read only in event handlers and effects. */
const nowMs = () => Date.now();
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export function InterviewFlow({
  lang,
  person,
  ownerName,
  answerer: presetAnswerer,
  initial,
  only,
  live,
  meter,
  kin = [],
  holderRole = null,
  onSave,
  onClose,
  onPapers,
  onSeeCard,
}: {
  lang: LanguageCode;
  person: Person;
  ownerName: string | null;
  answerer: Answerer | null;
  initial: Background;
  only: Topic | null;
  live: boolean;
  meter: Meter;
  /** Family history already on this phone, from blood relatives' own records. */
  kin?: KinLine[];
  /** Who the phone holder is to this person ("mother"), for "Me, Lakshmi (mother)". */
  holderRole?: string | null;
  onSave: (bg: Background) => void;
  onClose: () => void;
  /** Old papers for this person, offered when the interview is done. */
  onPapers: () => void;
  onSeeCard: () => void;
}) {
  const [state, dispatch] = useReducer(reduce, null, () => startInterview({ bg: initial, answerer: presetAnswerer, only }));
  const [now] = useState(nowMs);
  // A first interview opens with two screens: what happens to the voice (and who answers),
  // then how the call works, spoken aloud.
  const [intro, setIntro] = useState<"consent" | "how" | null>(() => (Object.keys(initial.topics).length === 0 && !initial.draft && !only ? "consent" : null));
  const [reviewNotice, setReviewNotice] = useState<"noChange" | "failed" | "question" | null>(null);
  // What the last change on the review did, named: "Took off Telma 40 · Added BP".
  const [reviewSummary, setReviewSummary] = useState<string | null>(null);
  const [mic, setMic] = useState<Mic>("idle");
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [micBlocked, setMicBlocked] = useState(false);
  const [hiddenUndo, setHiddenUndo] = useState<InterviewState["undo"]>(null);
  const [changing, setChanging] = useState(false);
  const { say, speaking } = useSpeech(live);
  const recorder = useRef<Recorder | null>(null);
  const handsFree = useRef(false);
  const busy = useRef(false);
  // The latest state and question, for steps that finish after an await.
  const stateRef = useRef(state);
  const promptRef = useRef<{ text: string; spoken: string; key: string } | null>(null);
  const listenRef = useRef<(fromTap: boolean) => void>(() => undefined);
  useEffect(() => {
    stateRef.current = state;
  });

  const newId = () => crypto.randomUUID();
  const source = (via: "voice" | "tap" | "typed") => sourceFor(stateRef.current.answerer, via, nowMs());
  const family = state.answerer?.by === "family";
  const canListen = live && recordingSupported() && !micBlocked;
  const undoShown = !!state.undo && hiddenUndo !== state.undo;

  // Save after every change: what was confirmed, plus anything noted but not yet confirmed.
  useEffect(() => {
    onSave(snapshot(state, nowMs()));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save on content changes only
  }, [state.bg, state.pending]);

  // "Saved as no. Undo" stays for a few seconds.
  useEffect(() => {
    if (!state.undo) return;
    const undo = state.undo;
    const id = window.setTimeout(() => setHiddenUndo(undo), 5000);
    return () => window.clearTimeout(id);
  }, [state.undo]);

  // Stop listening if the screen closes.
  useEffect(
    () => () => {
      recorder.current?.cancel();
      player.stop();
    },
    [],
  );

  const phase = state.phase;
  const topic = phase.name === "ask" || phase.name === "readback" ? phase.topic : null;
  const pending = topic ? state.pending[topic] : [];
  const fItem = followupItem(state);

  /** What is asked on this screen, as text (also spoken), and the shorter form for when no voice can say the full one. */
  const prompt = useMemo((): { text: string; spoken: string; key: string } | null => {
    if (phase.name === "ask") {
      const step = phase.step;
      if (step.kind === "gate") {
        const k = `hx.${family ? "qf" : "q"}.${phase.topic}` as StringKey;
        return { text: t(lang, k), spoken: t(lang, k), key: `${phase.topic}:gate` };
      }
      if (step.kind === "more") {
        const list = state.pending[phase.topic].map((i) => itemLabel(i, lang));
        if (list.length === 0) return { text: t(lang, "hx.more"), spoken: t(lang, "hx.more"), key: `${phase.topic}:more0` };
        const said = t(lang, "say.hx.youSaid", { list: list.join(", ") });
        return { text: said, spoken: live ? said : t(lang, "hx.anyOther"), key: `${phase.topic}:more${list.length}` };
      }
      const q = t(lang, `hx.f.${step.slot}` as StringKey);
      const label = fItem ? itemLabel(fItem, lang) : "";
      return { text: q, spoken: live && label ? `${label}. ${q}` : q, key: `${step.itemId}:${step.slot}` };
    }
    if (phase.name === "readback") {
      const list = state.pending[phase.topic].map((i) => itemLabel(i, lang)).join(", ");
      return { text: t(lang, "hx.isRight"), spoken: t(lang, "say.hx.noted", { list }), key: `rb:${phase.topic}:${list}` };
    }
    if (phase.name === "review") return { text: t(lang, "hx.reviewTitle"), spoken: t(lang, "say.hx.review"), key: "review" };
    if (phase.name === "done") return { text: t(lang, "hx.doneTitle"), spoken: t(lang, "say.hx.done"), key: "done" };
    return null;
  }, [phase, family, lang, live, state.pending, fItem]);

  // ----- Understanding an answer -----

  /** A follow-up answer read in code; true if it was understood. */
  const fillSlot = (slot: Slot, itemId: string, text: string): boolean => {
    const at = nowMs();
    switch (slot) {
      case "since":
      case "when": {
        const since = parseSince(text, now);
        // A time the phone cannot work out ("jab beta hua") is still kept, as the words.
        const value = since ?? { year: null, approx: false, childhood: false, words: text.slice(0, 200) };
        dispatch({ type: "fill", itemId, patch: slot === "since" ? { since: value } : { when: value }, at });
        return true;
      }
      case "treatment": {
        const tr = parseTreatment(text);
        if (!tr.length) return false;
        dispatch({ type: "fill", itemId, patch: { treatment: tr }, at });
        return true;
      }
      case "relations": {
        const rel = parseRelations(text);
        if (!rel.length) return false;
        dispatch({ type: "fill", itemId, patch: { relations: rel }, at });
        return true;
      }
      case "reaction": {
        const r = parseReactions(text);
        if (!r.length) return false;
        dispatch({ type: "fill", itemId, patch: { reaction: r }, at });
        return true;
      }
    }
  };

  const handleText = async (text: string, via: "voice" | "typed") => {
    const s = stateRef.current;
    const ph = s.phase;
    const at = nowMs();
    if (ph.name === "readback") return correct(text, via);
    if (ph.name === "review") return reviewChange(text, via);
    if (ph.name !== "ask") return setMic("idle");
    const bare = bareAnswer(text);
    if (bare === "stop") {
      setMic("idle");
      return onClose();
    }
    if (bare) {
      setMic("idle");
      return dispatch({ type: "bare", answer: bare, via, at });
    }
    if (ph.step.kind === "followup" && fillSlot(ph.step.slot, ph.step.itemId, text)) return setMic("idle");
    // Open answers: the AI reads them (with a quick "okay" so the wait feels like listening).
    const local = () => localItems(text, ph.topic, at, { source: source(via), lang }, newId);
    if (!live) {
      setMic("idle");
      const items = local();
      return items.length ? dispatch({ type: "items", items, at }) : dispatch({ type: "unclear", notice: "unclear" });
    }
    setMic("thinking");
    void say(t(lang, "say.hx.ack"), lang);
    busy.current = true;
    try {
      const turn = await interviewTurn({ transcript: text, topic: ph.topic, language: lang, by: s.answerer?.by ?? "self", answerer: s.answerer?.name ?? null });
      if (turn.intent === "urgent") return dispatch({ type: "urgent" });
      if (turn.intent === "stop") return onClose();
      if (turn.intent === "question") {
        dispatch({ type: "unclear", notice: "question" });
        await say(t(lang, "hx.question"), lang);
        if (promptRef.current) void say(promptRef.current.spoken, lang);
        return;
      }
      if (turn.items.length) return dispatch({ type: "items", items: turn.items.map((i) => ({ ...i, source: { ...i.source, via, by: s.answerer?.by ?? "self", answerer: s.answerer?.by === "family" ? s.answerer.name : null } })), at });
      if (turn.intent === "none" || turn.intent === "unknown" || turn.intent === "declined") {
        return dispatch({ type: "bare", answer: turn.intent === "none" ? "no" : turn.intent, via, at });
      }
      // The AI found nothing it could quote: the phone's own word lists may still know the words
      // ("bas BP hai"). Medicines are not guessed this way: any words would pass as a name.
      const known = ph.topic === "medicines" ? [] : local().filter((i) => i.code);
      if (known.length) return dispatch({ type: "items", items: known, at });
      dispatch({ type: "unclear", notice: "unclear" });
    } catch {
      // The server could not be reached: typed words are still kept from the word lists.
      const items = via === "typed" ? local() : [];
      if (items.length) dispatch({ type: "items", items, at });
      else dispatch({ type: "unclear", notice: "failed" });
    } finally {
      busy.current = false;
      setMic("idle");
    }
  };

  /** A spoken or typed correction on the read-back: "BP nahi hai, sirf sugar". */
  const correct = async (text: string, via: "voice" | "typed") => {
    const s = stateRef.current;
    if (s.phase.name !== "readback") return;
    const tp = s.phase.topic;
    const at = nowMs();
    const bare = bareAnswer(text);
    setChanging(false);
    if (bare === "yes") {
      setMic("idle");
      return dispatch({ type: "confirm", at });
    }
    if (bare) return setMic("idle");
    let added: BackgroundItem[] = [];
    if (live) {
      setMic("thinking");
      try {
        const turn = await interviewTurn({ transcript: text, topic: tp, language: lang, by: s.answerer?.by ?? "self", answerer: s.answerer?.name ?? null });
        added = turn.items.filter((i) => i.topic === tp && !i.unsure);
      } catch {
        added = [];
      }
    } else {
      added = localItems(text, tp, at, { source: source(via), lang }, newId);
    }
    // Anything named next to a "no" is taken off; anything new is added. The read-back then shows the result.
    const current = stateRef.current.pending[tp];
    const kept = current.filter((i) => {
      const names = [i.labelEn, i.labelLocal ?? "", itemLabel(i, lang), i.words ?? ""].filter((n) => n && n.length > 1);
      return !names.some((n) => negatedNear(text, n));
    });
    const fresh = added.filter((a) => !kept.some((k) => (k.code && a.code ? k.code === a.code : k.labelEn.toLowerCase() === a.labelEn.toLowerCase())) && !negatedNear(text, a.words ?? a.labelEn));
    setMic("idle");
    if (kept.length === current.length && fresh.length === 0) return dispatch({ type: "unclear", notice: "unclear" });
    dispatch({ type: "replacePending", topic: tp, items: [...kept, ...fresh] });
  };

  /**
   * A spoken or typed change on the review screen, across every topic:
   * "BP nahi hai, sugar 2010 se hai, aur Telma bhi leta hoon". Read on the
   * server and checked against the words; with no server, the word lists
   * still take things off and add common illnesses, allergies and operations.
   */
  const reviewChange = async (text: string, via: "voice" | "typed") => {
    const s = stateRef.current;
    if (s.phase.name !== "review") return;
    const at = nowMs();
    setReviewNotice(null);
    if (bareAnswer(text) === "yes") {
      setMic("idle");
      return dispatch({ type: "finish" });
    }
    const local = (): Pick<ReviewResult, "remove" | "update" | "add" | "quick"> => {
      const remove = s.bg.items
        .filter((i) => [i.labelEn, i.labelLocal ?? "", itemLabel(i, lang)].some((n) => n.length > 1 && negatedNear(text, n)))
        .map((i) => i.id);
      const add = (["conditions", "allergies", "procedures"] as const).flatMap((tp) =>
        localItems(text, tp, at, { source: source(via), lang }, newId).filter((i) => i.code),
      );
      return { remove, update: [], add, quick: {} };
    };
    let change: Pick<ReviewResult, "remove" | "update" | "add" | "quick">;
    if (live) {
      setMic("thinking");
      busy.current = true;
      try {
        const list: ReviewListItem[] = s.bg.items.map((i) => ({ id: i.id, topic: i.topic, labelEn: i.labelEn, labelLocal: i.labelLocal, code: i.code }));
        const r = await interviewReview({ transcript: text, language: lang, by: s.answerer?.by ?? "self", answerer: s.answerer?.name ?? null, items: list });
        if (r.intent === "urgent") return dispatch({ type: "urgent" });
        if (r.intent === "question") {
          setReviewNotice("question");
          void say(t(lang, "hx.question"), lang);
          return;
        }
        if (r.intent === "none") return;
        const by = s.answerer?.by ?? "self";
        change = { ...r, add: r.add.map((i) => ({ ...i, source: { ...i.source, via, by, answerer: by === "family" ? (s.answerer?.name ?? null) : null } })) };
      } catch {
        if (via !== "typed") {
          setReviewNotice("failed");
          return;
        }
        change = local();
      } finally {
        busy.current = false;
        setMic("idle");
      }
    } else {
      change = local();
    }
    setMic("idle");
    const items = applyReviewChange(s.bg.items, change);
    const quick = { ...s.bg.quick, ...change.quick };
    const same = items.length === s.bg.items.length && items.every((i, n) => i === s.bg.items[n]) && Object.keys(change.quick).length === 0;
    if (same) return setReviewNotice("noChange");
    setReviewSummary(summarize(s.bg.items, items, s.bg.quick.bloodGroup !== quick.bloodGroup ? quick.bloodGroup : undefined));
    dispatch({ type: "reviewChange", items, quick, source: source(via), at });
  };

  /** Names what a change did, so a change that only partly worked is plain to see. */
  const summarize = (before: BackgroundItem[], after: BackgroundItem[], blood?: string): string => {
    const names = (list: BackgroundItem[]) => list.map((i) => itemLabel(i, lang)).join(", ");
    const removed = before.filter((b) => !after.some((a) => a.id === b.id));
    const added = after.filter((a) => !before.some((b) => b.id === a.id));
    const changed = after.filter((a) => before.some((b) => b.id === a.id && b !== a));
    return [
      removed.length ? t(lang, "hx.rv.removed", { list: names(removed) }) : null,
      added.length ? t(lang, "hx.rv.added", { list: names(added) }) : null,
      changed.length ? t(lang, "hx.rv.changed", { list: names(changed) }) : null,
      blood ? t(lang, "hx.rv.blood", { group: blood === "unknown" ? t(lang, "hx.dontKnow") : blood }) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  // ----- Listening -----

  const stopListening = async () => {
    const rec = recorder.current;
    if (!rec) return;
    recorder.current = null;
    meter.reset();
    const result = await rec.stop();
    if (!result.speechDetected || result.durationSec < 0.5) {
      setMic("idle");
      dispatch({ type: "unclear", notice: "noSpeech" });
      return;
    }
    setMic("thinking");
    let text = "";
    try {
      text = await transcribeAnswer(result.wav, lang);
    } catch {
      // One retry: a phone switching networks often fails just once.
      try {
        text = await transcribeAnswer(result.wav, lang);
      } catch {
        setMic("idle");
        dispatch({ type: "unclear", notice: "failed" });
        return;
      }
    }
    if (!text) {
      setMic("idle");
      dispatch({ type: "unclear", notice: "noSpeech" });
      return;
    }
    await handleText(text, "voice");
  };

  const startListening = async (fromTap: boolean) => {
    if (!canListen || recorder.current || busy.current) return;
    player.stop();
    const rec = new Recorder();
    recorder.current = rec;
    const s = stateRef.current;
    // Yes/no and follow-ups end after a short pause; open answers get a little longer, changes on the review longest.
    const short = s.phase.name === "ask" && s.phase.step.kind !== "more";
    const pause = short ? 0.9 : s.phase.name === "review" ? 1.8 : 1.3;
    try {
      await rec.start({
        maxSec: 30,
        silenceSec: pause,
        leadSec: 7,
        mustRun: !fromTap,
        onLevel: (level, elapsed) => meter.set(level, elapsed),
        onAutoStop: () => void stopListening(),
      });
      setMic("listening");
      if (fromTap) handsFree.current = true;
    } catch (err) {
      recorder.current = null;
      setMic("idle");
      if (err instanceof NeedsTapError) handsFree.current = false;
      else setMicBlocked(true);
    }
  };
  useEffect(() => {
    listenRef.current = (fromTap) => void startListening(fromTap);
  });

  // Ask each new question out loud; then, where the phone allows it, listen without a tap.
  const spokenKey = useRef<string | null>(null);
  useEffect(() => {
    promptRef.current = prompt;
    if (intro || !prompt || spokenKey.current === prompt.key) return;
    spokenKey.current = prompt.key;
    let cancelled = false;
    void (async () => {
      await say(prompt.spoken, lang);
      const s = stateRef.current;
      if (cancelled || !handsFree.current || s.phase.name !== "ask" || s.reasks > 0) return;
      listenRef.current(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [intro, prompt, say, lang]);

  // ----- Taps -----

  const tapMic = () => {
    player.unlock();
    setReviewNotice(null);
    if (mic === "listening") return void stopListening();
    if (mic === "thinking") return;
    if (speaking) player.stop();
    void startListening(true);
  };

  const tapBare = (answer: "no" | "unknown" | "declined" | "yes") => {
    recorder.current?.cancel();
    recorder.current = null;
    setMic("idle");
    dispatch({ type: "bare", answer, via: "tap", at: nowMs() });
  };

  const toggle = (item: BackgroundItem) => dispatch({ type: "toggleChip", item, at: nowMs() });
  const fill = (patch: Partial<BackgroundItem>) => fItem && dispatch({ type: "fill", itemId: fItem.id, patch, at: nowMs() });

  const submitTyped = () => {
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    setTyping(false);
    void handleText(text, "typed");
  };

  // ----- Screens -----

  const close = (
    <button type="button" className={styles.close} onClick={onClose} aria-label={both(lang, "hx.close")}>
      <Icon name="close" size={22} />
    </button>
  );

  if (intro === "how" && phase.name !== "who") {
    return <HowItWorks lang={lang} say={say} close={close} onStart={() => {
      player.unlock();
      // The tap that starts the questions also lets the phone listen after each one without another tap.
      handsFree.current = true;
      setIntro(null);
    }} />;
  }

  if (intro === "consent" || phase.name === "who") {
    const choose = (a: Answerer | null) => {
      player.unlock();
      setIntro(intro ? "how" : null);
      if (a) dispatch({ type: "who", answerer: a, at: nowMs() });
    };
    return (
      <div className={styles.shell} lang={htmlLang(lang)}>
        <div className={styles.top}>{close}</div>
        <div className={styles.center}>
          <h1 className={styles.title}>{t(lang, "hx.title")}</h1>
          <p className={styles.lead}>{t(lang, "hx.consent")}</p>
          {phase.name === "who" ? (
            <>
              <p className={styles.question}>{t(lang, "hx.whoTitle")}</p>
              <p className={styles.note}>{t(lang, "hx.consentFamily", { name: firstName(person.name) })}</p>
              <div className={styles.stack}>
                <button type="button" className={appStyles.primaryBtn} onClick={() => choose({ by: "self", name: null })}>
                  {t(lang, "hx.whoSelf", { name: firstName(person.name) })}
                </button>
                {ownerName && (
                  <button type="button" className={appStyles.secondaryBtn} onClick={() => choose({ by: "family", name: ownerName })}>
                    {holderRole
                      ? t(lang, "hx.whoMeRole", { name: firstName(ownerName), role: t(lang, `role.${holderRole}` as StringKey) })
                      : t(lang, "hx.whoMe", { name: firstName(ownerName) })}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              {family && <p className={styles.note}>{t(lang, "hx.consentFamily", { name: firstName(person.name) })}</p>}
              <button type="button" className={appStyles.primaryBtn} onClick={() => choose(null)}>
                {t(lang, "hx.begin")}
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  if (phase.name === "urgent") {
    return (
      <div className={styles.shell} lang={htmlLang(lang)}>
        <div className={styles.center} role="alertdialog" aria-labelledby="hx-urgent">
          <h1 id="hx-urgent" className={styles.title}>
            {t(lang, "hx.urgentTitle")}
          </h1>
          <p className={styles.lead}>{t(lang, "hx.urgentBody")}</p>
          <div className={styles.stack}>
            <a className={`${appStyles.primaryBtn} ${styles.callBtn}`} href="tel:112">
              {t(lang, "hx.call112")}
            </a>
            <a className={`${appStyles.secondaryBtn} ${styles.callBtn}`} href="tel:108">
              {t(lang, "hx.call108")}
            </a>
            <button type="button" className={appStyles.ghostBtn} onClick={() => dispatch({ type: "resume" })}>
              {t(lang, "hx.urgentContinue")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase.name === "review") {
    const q = state.bg.quick;
    const habitWord = (v: string | undefined) =>
      v === "yes" ? t(lang, "hx.h.yes") : v === "past" ? t(lang, "hx.h.past") : v === "no" ? t(lang, "hx.h.no") : v === "declined" ? t(lang, "hx.preferNot") : null;
    const pregWord = (v: string | undefined) =>
      v === "pregnant" ? t(lang, "hx.pg.pregnant") : v === "breastfeeding" ? t(lang, "hx.pg.breastfeeding") : habitWord(v);
    const quickRows: Array<[string, string | null]> = [
      [t(lang, "hx.rv.bloodGroup"), q.bloodGroup ? (q.bloodGroup === "unknown" ? t(lang, "hx.dontKnow") : q.bloodGroup) : null],
      [t(lang, "hx.rv.tobacco"), habitWord(q.tobacco)],
      [t(lang, "hx.rv.alcohol"), habitWord(q.alcohol)],
      [t(lang, "hx.rv.pregnancy"), pregWord(q.pregnancy)],
    ];
    const statusText = (tp: Topic) => {
      const st = state.bg.topics[tp]?.status;
      return st && st !== "answered" ? t(lang, `hx.status.${st}` as StringKey) : t(lang, "hx.rv.notAsked");
    };
    // Notices from listening (nothing heard, server not reached) show here too.
    const heard = reviewNotice ?? (state.notice === "noSpeech" ? "noSpeech" : state.notice === "failed" ? "failed" : null);
    const reviewNoticeText =
      heard === "noChange"
        ? t(lang, "hx.reviewNoChange")
        : heard === "failed"
          ? t(lang, "hx.failed")
          : heard === "question"
            ? t(lang, "hx.question")
            : heard === "noSpeech"
              ? t(lang, "hx.reask")
              : null;
    return (
      <div className={styles.shell} lang={htmlLang(lang)}>
        <div className={styles.top}>
          {close}
          <span className={styles.progressText}>{firstName(person.name)}</span>
        </div>
        <div className={styles.scroll}>
          <div className={styles.ask}>
            <h1 className={styles.question}>{t(lang, "hx.reviewTitle")}</h1>
            <p className={styles.note}>{t(lang, "hx.reviewLead", { speak: t(lang, "hx.speak") })}</p>
          </div>
          {TOPICS.map((tp) => {
            const items = isItemTopic(tp) ? state.bg.items.filter((i) => i.topic === tp) : [];
            const shown = tp === "habits" ? quickRows.filter(([, v]) => v) : [];
            return (
              <section key={tp} className={styles.reviewGroup} aria-labelledby={`rv-${tp}`}>
                <div className={styles.reviewHead}>
                  <h2 id={`rv-${tp}`} className={styles.reviewTitle}>
                    {t(lang, `hx.topic.${tp}` as StringKey)}
                  </h2>
                  <button
                    type="button"
                    className={styles.action}
                    onClick={() => dispatch({ type: "reopen", topic: tp })}
                    aria-label={both(lang, "hx.changeTopic", { topic: t(lang, `hx.topic.${tp}` as StringKey) })}
                  >
                    {t(lang, "hx.change")}
                  </button>
                </div>
                {items.length > 0 ? (
                  <ul className={styles.noted}>
                    {items.map((item) => (
                      <li key={item.id} className={styles.notedRow}>
                        <span className={styles.notedText}>
                          <span className={styles.notedName}>{itemLabel(item, lang)}</span>
                          {itemDetail(item, lang) && <span className={styles.notedDetail}>{itemDetail(item, lang)}</span>}
                        </span>
                        <button
                          type="button"
                          className={styles.removeBtn}
                          onClick={() => {
                            setReviewSummary(t(lang, "hx.rv.removed", { list: itemLabel(item, lang) }));
                            dispatch({ type: "reviewRemove", itemId: item.id, at: nowMs() });
                          }}
                          aria-label={t(lang, "hx.remove", { name: itemLabel(item, lang) })}
                        >
                          <Icon name="close" size={18} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : shown.length > 0 ? (
                  <ul className={styles.noted}>
                    {shown.map(([label, value]) => (
                      <li key={label} className={styles.notedRow}>
                        <span className={styles.notedText}>
                          <span className={styles.notedDetail}>{label}</span>
                          <span className={styles.notedName}>{value}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.reviewEmpty}>{statusText(tp)}</p>
                )}
              </section>
            );
          })}
          {typing && (
            <form
              className={styles.typeRow}
              onSubmit={(e) => {
                e.preventDefault();
                submitTyped();
              }}
            >
              <label className={appStyles.srOnly} htmlFor="hx-type">
                {t(lang, "hx.typeLabel")}
              </label>
              <input
                id="hx-type"
                className={styles.input}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                maxLength={300}
                autoFocus
                enterKeyHint="send"
                placeholder={t(lang, "hx.typeLabel")}
              />
              <button type="submit" className={styles.sendBtn} disabled={!typed.trim()}>
                {t(lang, "hx.send")}
              </button>
            </form>
          )}
        </div>
        <div className={styles.footer}>
          {state.reviewUndo && (
            <div className={styles.undoBar} role="status">
              <span>{reviewSummary}</span>
              <button type="button" className={styles.undoBtn} onClick={() => dispatch({ type: "reviewUndo" })}>
                {t(lang, "hx.undo")}
              </button>
            </div>
          )}
          {reviewNoticeText && (
            <p className={styles.notice} role="status">
              {reviewNoticeText}
            </p>
          )}
          {micBlocked && <p className={styles.notice}>{t(lang, "hx.micBlocked")}</p>}
          {canListen && <SpeakControl lang={lang} mic={mic} meter={meter} onTap={tapMic} hint="hx.reviewHint" quiet />}
          <button type="button" className={appStyles.primaryBtn} disabled={mic !== "idle"} onClick={() => dispatch({ type: "finish" })}>
            {t(lang, "hx.reviewSave")}
          </button>
          <div className={styles.actions}>
            <button type="button" className={styles.action} onClick={() => setTyping((v) => !v)} aria-expanded={typing}>
              {t(lang, "hx.typeInstead")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase.name === "done") {
    const counts = TOPICS.filter((tp) => state.bg.topics[tp]).length;
    return (
      <div className={styles.shell} lang={htmlLang(lang)}>
        <div className={styles.center}>
          <svg className={styles.tick} viewBox="0 0 52 52" aria-hidden="true">
            <circle cx="26" cy="26" r="24" />
            <path d="M15 27l7 7 15-16" />
          </svg>
          <h1 className={styles.title}>{t(lang, "hx.doneTitle")}</h1>
          <p className={styles.lead}>{t(lang, "hx.doneBody")}</p>
          <p className={styles.note}>{t(lang, "hx.progress", { done: counts, total: TOPICS.length })}</p>
          <div className={styles.stack}>
            <button type="button" className={appStyles.primaryBtn} onClick={onSeeCard}>
              {t(lang, "hx.seeCard")}
            </button>
            <button type="button" className={appStyles.secondaryBtn} onClick={onPapers}>
              {t(lang, "hx.addPapers")}
            </button>
            <button type="button" className={appStyles.secondaryBtn} onClick={onClose}>
              {t(lang, "hx.done")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Progress: which topic of six, as dots.
  const current = phase.name === "quick" ? "habits" : topic;
  const index = current ? TOPICS.indexOf(current) : 0;
  const dots = (
    <div className={styles.progress}>
      <span className={styles.dots} aria-hidden="true">
        {TOPICS.map((tp, i) => (
          <span key={tp} className={state.bg.topics[tp] ? styles.dotDone : i === index ? styles.dotNow : styles.dot} />
        ))}
      </span>
      <span className={styles.progressText}>
        {current ? t(lang, `hx.topic.${current}` as StringKey) : ""} · {firstName(person.name)}
      </span>
    </div>
  );

  const undoBar =
    undoShown && state.undo ? (
      <div className={styles.undoBar} role="status">
        <span>
          {t(lang, `hx.topic.${state.undo.topic}` as StringKey)}: {t(lang, "hx.savedNo")}
        </span>
        <button type="button" className={styles.undoBtn} onClick={() => dispatch({ type: "undoNo" })}>
          {t(lang, "hx.undo")}
        </button>
      </div>
    ) : null;

  if (phase.name === "quick") {
    const q = state.bg.quick;
    const habits = asksHabits(person, state.answerer, now);
    const pregnancy = asksPregnancy(person, state.answerer, now);
    const row = <K extends keyof typeof q>(field: K, value: NonNullable<(typeof q)[K]>, label: string) => (
      <button
        key={String(value)}
        type="button"
        className={q[field] === value ? styles.chipOn : styles.chip}
        aria-pressed={q[field] === value}
        onClick={() => dispatch({ type: "quick", patch: { [field]: value } })}
      >
        {label}
      </button>
    );
    return (
      <div className={styles.shell} lang={htmlLang(lang)}>
        <div className={styles.top}>
          {close}
          {dots}
        </div>
        <div className={styles.scroll}>
          <h1 className={styles.question}>{t(lang, "hx.quickTitle")}</h1>
          <p className={styles.note}>{t(lang, "hx.quickNote")}</p>
          {habits && (
            <>
              <fieldset className={styles.group}>
                <legend className={styles.groupLabel}>{t(lang, "hx.tobacco")}</legend>
                <div className={styles.chips}>
                  {row("tobacco", "yes", t(lang, "hx.h.yes"))}
                  {row("tobacco", "past", t(lang, "hx.h.past"))}
                  {row("tobacco", "no", t(lang, "hx.h.no"))}
                  {row("tobacco", "declined", t(lang, "hx.preferNot"))}
                </div>
              </fieldset>
              <fieldset className={styles.group}>
                <legend className={styles.groupLabel}>{t(lang, "hx.alcohol")}</legend>
                <div className={styles.chips}>
                  {row("alcohol", "yes", t(lang, "hx.h.yes"))}
                  {row("alcohol", "past", t(lang, "hx.h.past"))}
                  {row("alcohol", "no", t(lang, "hx.h.no"))}
                  {row("alcohol", "declined", t(lang, "hx.preferNot"))}
                </div>
              </fieldset>
            </>
          )}
          {pregnancy && (
            <fieldset className={styles.group}>
              <legend className={styles.groupLabel}>{t(lang, "hx.pregnancy")}</legend>
              <div className={styles.chips}>
                {row("pregnancy", "pregnant", t(lang, "hx.pg.pregnant"))}
                {row("pregnancy", "breastfeeding", t(lang, "hx.pg.breastfeeding"))}
                {row("pregnancy", "no", t(lang, "hx.h.no"))}
                {row("pregnancy", "declined", t(lang, "hx.preferNot"))}
              </div>
            </fieldset>
          )}
          <fieldset className={styles.group}>
            <legend className={styles.groupLabel}>{t(lang, "hx.bloodGroup")}</legend>
            <div className={styles.chips}>
              {BLOOD_GROUPS.map((g) => row("bloodGroup", g, g === "unknown" ? t(lang, "hx.dontKnow") : g))}
            </div>
          </fieldset>
        </div>
        <div className={styles.footer}>
          {undoBar}
          <button type="button" className={appStyles.primaryBtn} onClick={() => dispatch({ type: "quickDone", at: nowMs() })}>
            {t(lang, "hx.save")}
          </button>
          <button type="button" className={appStyles.ghostBtn} onClick={() => dispatch({ type: "skipTopic", at: nowMs() })}>
            {t(lang, "hx.skipTopic")}
          </button>
        </div>
      </div>
    );
  }

  if (!topic || !prompt) return null;
  const notice = state.notice;
  const noticeText =
    notice === "noSpeech"
      ? t(lang, "hx.reask")
      : notice === "question"
        ? t(lang, "hx.question")
        : notice === "failed"
          ? t(lang, "hx.failed")
          : notice === "unclear"
            ? t(lang, "hx.unclear")
            : null;

  const notedList =
    pending.length > 0 ? (
      <ul className={styles.noted} aria-label={t(lang, "hx.noted")}>
        {pending.map((item) => (
          <li key={item.id} className={styles.notedRow}>
            <span className={styles.notedText}>
              <span className={styles.notedName}>{itemLabel(item, lang)}</span>
              {itemDetail(item, lang) && <span className={styles.notedDetail}>{itemDetail(item, lang)}</span>}
            </span>
            {phase.name === "readback" && (
              <button
                type="button"
                className={styles.removeBtn}
                onClick={() => dispatch({ type: "remove", itemId: item.id })}
                aria-label={t(lang, "hx.remove", { name: itemLabel(item, lang) })}
              >
                <Icon name="close" size={18} />
              </button>
            )}
          </li>
        ))}
      </ul>
    ) : null;

  const addChip = (make: (b: { id: string; source: ReturnType<typeof source>; lang: LanguageCode }) => BackgroundItem) =>
    toggle(make({ id: newId(), source: source("tap"), lang }));

  return (
    <div className={phase.name === "ask" && canListen ? `${styles.shell} ${styles.shellAsk}` : styles.shell} lang={htmlLang(lang)}>
      <div className={styles.top}>
        {close}
        {dots}
      </div>
      <div className={styles.scroll}>
        {/* Keyed by the question, so each new one arrives with its own entrance. */}
        <div key={prompt.key} className={styles.ask}>
          {fItem && <p className={styles.eyebrow}>{itemLabel(fItem, lang)}</p>}
          <h1 className={styles.question} aria-live="polite">
            {prompt.text}
          </h1>
          {(live || prompt.spoken === prompt.text) && (
            <button type="button" className={styles.hear} onClick={() => void say(prompt.spoken, lang)} aria-label={both(lang, "hx.hearAgain")}>
              <Icon name="speaker" size={18} /> {t(lang, "hx.hearAgain")}
            </button>
          )}
        </div>
        {noticeText && (
          <p className={styles.notice} role="status">
            {noticeText}
          </p>
        )}
        {!live && <p className={styles.note}>{t(lang, "hx.liveOff")}</p>}
        {micBlocked && <p className={styles.notice}>{t(lang, "hx.micBlocked")}</p>}
        {phase.name === "ask" && phase.topic === "family" && <KinKnown lang={lang} lines={newKin(kin, state.bg)} />}
        {notedList}
        {state.removed && phase.name === "readback" && (
          <div className={styles.undoBar} role="status">
            <span>{t(lang, "hx.removed", { name: itemLabel(state.removed.item, lang) })}</span>
            <button type="button" className={styles.undoBtn} onClick={() => dispatch({ type: "undoRemove" })}>
              {t(lang, "hx.undo")}
            </button>
          </div>
        )}
        {/* It is an interview: answers are spoken. The tap options appear only when speaking cannot
            work (no microphone, no live voice) or after two answers it could not use. */}
        {phase.name === "ask" && (!canListen || state.reasks >= 2) && (
          <AnswerChips
            lang={lang}
            topic={phase.topic}
            step={phase.step}
            pending={pending}
            lean={state.reasks > 0}
            onBare={tapBare}
            onAdd={addChip}
            onFill={fill}
          />
        )}
        {typing && (
          <form
            className={styles.typeRow}
            onSubmit={(e) => {
              e.preventDefault();
              submitTyped();
            }}
          >
            <label className={appStyles.srOnly} htmlFor="hx-type">
              {t(lang, "hx.typeLabel")}
            </label>
            <input
              id="hx-type"
              className={styles.input}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              maxLength={300}
              autoFocus
              enterKeyHint="send"
              placeholder={t(lang, "hx.typeLabel")}
            />
            <button type="submit" className={styles.sendBtn} disabled={!typed.trim()}>
              {t(lang, "hx.send")}
            </button>
          </form>
        )}
      </div>

      <div className={styles.footer}>
        {undoBar}
        {phase.name === "readback" ? (
          <div className={styles.stack}>
            {changing && <p className={styles.note}>{t(lang, "hx.sayChange")}</p>}
            <button type="button" className={appStyles.primaryBtn} onClick={() => dispatch({ type: "confirm", at: nowMs() })}>
              {t(lang, "hx.yesCorrect")}
            </button>
            <div className={styles.row}>
              {canListen && (
                <button
                  type="button"
                  className={mic === "listening" ? `${appStyles.secondaryBtn} ${styles.listeningBtn}` : appStyles.secondaryBtn}
                  disabled={mic === "thinking"}
                  onClick={() => {
                    setChanging(true);
                    tapMic();
                  }}
                >
                  {mic === "listening" ? t(lang, "hx.listening") : mic === "thinking" ? t(lang, "hx.thinking") : t(lang, "hx.changeVoice")}
                </button>
              )}
              <button type="button" className={appStyles.secondaryBtn} onClick={() => dispatch({ type: "addMore" })}>
                {t(lang, "hx.addMore")}
              </button>
            </div>
          </div>
        ) : (
          canListen && <SpeakControl lang={lang} mic={mic} meter={meter} onTap={tapMic} hint="hx.hintAsk" />
        )}
        <div className={styles.actions}>
          <button type="button" className={styles.action} onClick={() => setTyping((v) => !v)} aria-expanded={typing}>
            {t(lang, "hx.typeInstead")}
          </button>
          <button type="button" className={styles.action} onClick={() => dispatch({ type: "skipTopic", at: nowMs() })}>
            {t(lang, "hx.skipTopic")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * How the call works, spoken aloud as it appears: a few questions, answered
 * from memory, by speaking when each question ends, and everything can be
 * changed at the end.
 */
function HowItWorks({
  lang,
  say,
  close,
  onStart,
}: {
  lang: LanguageCode;
  say: (text: string, lang: LanguageCode) => Promise<void>;
  close: React.ReactNode;
  onStart: () => void;
}) {
  const spoken = useRef(false);
  useEffect(() => {
    if (spoken.current) return;
    spoken.current = true;
    void say(t(lang, "say.hx.intro"), lang);
  }, [say, lang]);
  const steps: Array<[IconName, StringKey]> = [
    ["list", "hx.how1"],
    ["clock", "hx.how2"],
    ["mic", "hx.how3"],
    ["check", "hx.how4"],
  ];
  return (
    <div className={styles.shell} lang={htmlLang(lang)}>
      <div className={styles.top}>{close}</div>
      <div className={styles.scroll}>
        <div className={styles.ask}>
          <h1 className={styles.title}>{t(lang, "hx.howTitle")}</h1>
          <button type="button" className={styles.hear} onClick={() => void say(t(lang, "say.hx.intro"), lang)} aria-label={both(lang, "hx.hearAgain")}>
            <Icon name="speaker" size={18} /> {t(lang, "hx.hearAgain")}
          </button>
        </div>
        <ol className={styles.how}>
          {steps.map(([icon, key]) => (
            <li key={key} className={styles.howStep}>
              <span className={styles.howIcon} aria-hidden="true">
                <Icon name={icon} size={22} />
              </span>
              <span className={styles.howText}>{t(lang, key)}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className={styles.footer}>
        <button type="button" className={appStyles.primaryBtn} onClick={onStart}>
          <Icon name="mic" size={22} />
          {t(lang, "hx.howStart")}
        </button>
      </div>
    </div>
  );
}

/**
 * The answers to tap for the question on screen: No and Not sure, the common
 * answers for the topic, or the choices for a follow-up. Every one does the
 * same as saying it.
 */
function AnswerChips({
  lang,
  topic,
  step,
  pending,
  lean,
  onBare,
  onAdd,
  onFill,
}: {
  lang: LanguageCode;
  topic: ItemTopic;
  step: Step;
  pending: BackgroundItem[];
  /** After a missed answer the plain answers are drawn stronger: tapping is the way on. */
  lean: boolean;
  onBare: (answer: "no" | "unknown") => void;
  onAdd: (make: (b: { id: string; source: Source; lang: LanguageCode }) => BackgroundItem) => void;
  onFill: (patch: Partial<BackgroundItem>) => void;
}) {
  const chip = (key: string, label: string, onClick: () => void, on = false, strong = false) => (
    <button key={key} type="button" className={on ? styles.chipOn : strong && lean ? styles.chipStrong : styles.chip} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );
  const dk = chip("dk", t(lang, "hx.dontKnow"), () => onBare("unknown"), false, true);
  let list: React.ReactNode[];
  if (step.kind === "followup") {
    const since = (c: "lt1" | "1to5" | "5to10" | "10plus" | "childhood") => chipSince(c, nowMs());
    switch (step.slot) {
      case "since":
        list = [...(["lt1", "1to5", "5to10", "10plus", "childhood"] as const).map((c) => chip(c, t(lang, `hx.s.${c}` as StringKey), () => onFill({ since: since(c) }))), dk];
        break;
      case "when":
        list = [
          chip("lt1", t(lang, "hx.w.lt1"), () => onFill({ when: since("lt1") })),
          chip("1to5", t(lang, "hx.w.1to5"), () => onFill({ when: since("1to5") })),
          chip("5plus", t(lang, "hx.w.5plus"), () => onFill({ when: { ...since("5to10"), year: new Date().getFullYear() - 5 } })),
          dk,
        ];
        break;
      case "treatment":
        list = [...(["tablets", "insulin", "inhaler", "none"] as const).map((tr) => chip(tr, t(lang, `hx.t.${tr}` as StringKey), () => onFill({ treatment: [tr] }))), dk];
        break;
      case "reaction":
        list = [...(["rash", "swelling", "breathing", "vomiting"] as const).map((r) => chip(r, t(lang, `hx.r.${r}` as StringKey), () => onFill({ reaction: [r] }))), dk];
        break;
      case "relations":
        list = [...(["mother", "father", "sibling", "grandparent"] as const).map((r) => chip(r, t(lang, `hx.rel.${r}` as StringKey), () => onFill({ relations: [r] }))), dk];
        break;
    }
  } else {
    const has = (pred: (i: BackgroundItem) => boolean) => pending.some(pred);
    const plain = (i: BackgroundItem) => i.code === null && i.words === null;
    const topicChips =
      topic === "conditions"
        ? CONDITION_CHIPS.map((c) => chip(c, t(lang, `hx.c.${c}` as StringKey), () => onAdd((b) => conditionChip(c, false, b)), has((i) => i.code === c)))
        : topic === "family"
          ? FAMILY_CHIPS.map((c) => chip(c, t(lang, `hx.c.${c}` as StringKey), () => onAdd((b) => conditionChip(c, true, b)), has((i) => i.code === c)))
          : topic === "allergies"
            ? (["medicine", "food"] as const).map((c) => chip(c, t(lang, `hx.a.${c}`), () => onAdd((b) => allergyChip(c, b)), has((i) => i.topic === "allergies" && plain(i) && i.category === c)))
            : topic === "procedures"
              ? (["operation", "stay"] as const).map((k) => chip(k, t(lang, `hx.p.${k}`), () => onAdd((b) => procedureChip(k, b)), has((i) => i.topic === "procedures" && plain(i) && i.kind === k)))
              : [];
    // Once something is noted, "No" becomes "That's all" (go on with what is noted).
    const no = pending.length
      ? chip("done", t(lang, "hx.thatsAll"), () => onBare("no"), false, true)
      : chip("no", t(lang, "hx.no"), () => onBare("no"), false, true);
    const unsure = chip("unsure", t(lang, "hx.notSure"), () => onBare("unknown"), false, true);
    list = step.kind === "gate" && !pending.length ? [no, unsure, ...topicChips] : [no, ...topicChips];
  }
  return list.length ? <div className={styles.chips}>{list}</div> : null;
}

/**
 * Family history the phone already knows from relatives' own records, shown
 * above the family question so nobody is asked what they already said. The
 * question is still asked, for everyone else in the family.
 */
function KinKnown({ lang, lines }: { lang: LanguageCode; lines: KinLine[] }) {
  if (!lines.length) return null;
  const byRelative = new Map<string, KinLine[]>();
  for (const l of lines) byRelative.set(l.relativeId, [...(byRelative.get(l.relativeId) ?? []), l]);
  return (
    <div className={styles.kin} role="note">
      <p className={styles.kinTitle}>{t(lang, "hx.kinKnown")}</p>
      <ul className={styles.kinList}>
        {[...byRelative.values()].map((group) => (
          <li key={group[0].relativeId}>
            <span className={styles.kinWho}>
              {t(lang, `hx.rel.${group[0].relation}` as StringKey)} ({group[0].relativeName}):
            </span>{" "}
            {group.map((l) => t(lang, `hx.c.${l.code}` as StringKey)).join(", ")}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Whether a topic holds items (habits do not). */
export const isItemTopic = (tp: Topic): tp is ItemTopic => (ITEM_TOPICS as readonly string[]).includes(tp);
