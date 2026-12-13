"use client";

import { useRouter } from "next/navigation";
import { addTransitionType, startTransition, useCallback, useEffect, useRef, useState, ViewTransition } from "react";
import { t, type StringKey } from "@/i18n";
import { player } from "@/lib/audio/player";
import { Recorder, recordingSupported, type RecordingResult } from "@/lib/audio/recorder";
import { ApiError, extract, fetchLiveAvailable, readPrescription, revise, transcribe, type TranscribeResult } from "@/lib/client/api";
import { prepareImage } from "@/lib/client/image";
import { medicineLabel, wordCount } from "@/lib/format";
import type { Dose } from "@/lib/schedule";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { makePerson, personTone, type Person, type PersonInput } from "@/lib/people";
import { mergePhoto, planFromPhoto } from "@/lib/prescription";
import { medicineSentence, readbackText, reminderText } from "@/lib/readback";
import {
  SAMPLE_DOCTOR_AUDIO,
  SAMPLE_DOCTOR_TEXT,
  SAMPLE_PRESCRIPTION_IMAGE,
  SAMPLE_REPLY_AUDIO,
  samplePlan,
  samplePlanCorrected,
  sampleVisitId,
} from "@/lib/sample";
import type { Medicine } from "@/lib/plan";
import { emptyBackground, type Topic } from "@/lib/background/schema";
import { defaultAnswerer, progress } from "@/lib/interview/machine";
import { BackgroundHub } from "./interview/BackgroundHub";
import { InterviewFlow } from "./interview/InterviewFlow";
import { PapersView } from "./papers/PapersView";
import { PaperView } from "./papers/PaperView";
import { TestsView } from "./labs/TestsView";
import { TestView } from "./labs/TestView";
import { checkedTestPapers } from "./labs/useTrends";
import type { AddProblem } from "./papers/usePapers";
import { addSuggestion } from "@/lib/papers/check";
import type { Paper } from "@/lib/papers/schema";
import type { Draft, Visit } from "@/lib/types";
import styles from "./app.module.css";
import { AppHeader, TabBar, type Tab } from "./chrome";
import { CloudSection } from "./views/CloudSection";
import { useAppData } from "./useAppData";
import { useSpeech } from "./useSpeech";
import { flagSimilar, pickCandidate } from "@/lib/medicine-resolve";
import { PersonChip } from "@/components/people/PersonChip";
import { createMeter } from "./meter";
import { ConfirmView } from "./views/ConfirmView";
import { DoctorCardView } from "./views/DoctorCardView";
import { kinHistory } from "@/lib/background/kin";
import { holderRole } from "@/lib/relations";
import { FixView } from "./views/FixView";
import { HistoryView } from "./views/HistoryView";
import { NameCheckSheet } from "./views/NameCheckSheet";
import { HomeView } from "./views/HomeView";
import { ListeningView, SampleListeningView } from "./views/ListeningView";
import { PersonView } from "./views/PersonView";
import { PhotoView } from "./views/PhotoView";
import { SettingsView } from "./views/SettingsView";
import { ProblemView, ProcessingView, RetryView } from "./views/StatusViews";
import { SummaryView } from "./views/SummaryView";
import { TodayView } from "./views/TodayView";

/** Why we ask again: we could not hear it, or we heard it but it was not a doctor's plan. */
type RetryReason = "unheard" | "notConsultation";

type View =
  | { name: "loading" }
  | { name: "home" }
  | { name: "listening"; maxSec: number; instruction: StringKey }
  | { name: "sampleListening" }
  /** patient: working out the patient's spoken answer, so shown in their language. */
  | { name: "processing"; patient?: boolean }
  | { name: "retry"; attempts: number; reason: RetryReason }
  | { name: "problem"; message: StringKey; canRetry: boolean }
  | { name: "confirm"; draft: Draft; removed?: { medicine: Medicine; index: number } }
  | { name: "fix"; draft: Draft }
  | { name: "photo"; sample: boolean; photoOnly: boolean }
  | { name: "summary"; visitId: string; justSaved: boolean }
  | { name: "history" }
  | { name: "today" }
  | { name: "doctor" }
  | { name: "settings" }
  | { name: "person"; personId: string | null; from: "doctor" | "settings" | "home" }
  /** One person's health history, and the interview that fills it. */
  | { name: "background"; personId: string; from: "home" | "settings" }
  | { name: "interview"; personId: string; only: Topic | null }
  /** One person's old papers, and one paper (back: where Back goes, when not the list). */
  | { name: "papers"; personId: string; back?: View }
  | { name: "paper"; personId: string; paperId: string; back?: View }
  /** One person's tests over time, and one test; back: the screen they came from. */
  | { name: "tests"; personId: string; back: View }
  | { name: "test"; personId: string; testKey: string; back: View };

/** edit: a row added, removed or changed in place; person: another person's card. */
type Motion = "push" | "pop" | "fade" | "edit" | "none";

const TABS: Record<string, Tab> = { home: "home", today: "today", history: "history", doctor: "doctor" };
// The consultation: up to 30 s, stops after 5 s of silence.
const CONSULT = { maxSec: 30, silenceSec: 5 };
// A spoken answer to "Is this right?": shorter.
const ANSWER = { maxSec: 15, silenceSec: 3 };
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The first screen once the app is ready: Home, or the phone holder's
 * interview when onboarding's health-history card sent them here with ?interview=1.
 */
function firstView(ownerId: string): View {
  const params = new URLSearchParams(window.location.search);
  if (params.get("interview") !== "1") return { name: "home" };
  params.delete("interview");
  const rest = params.toString();
  window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
  return { name: "interview", personId: ownerId, only: null };
}

export default function VoiceApp() {
  const router = useRouter();
  const data = useAppData();
  const { ready, settings, people, visits, taken, live, liveKnown, setLive, activePerson } = data;
  const { say, speaking } = useSpeech(live);

  const [view, setViewState] = useState<View>({ name: "loading" });
  // The live level and clock while recording live outside React (see meter.ts).
  const [meter] = useState(createMeter);
  // A save in progress: the ref stops a second tap (or a spoken "yes" racing a tap) from saving twice.
  const saving = useRef(false);
  const [savingNow, setSavingNow] = useState(false);
  // Speak was tapped before the server said whether live speech is on.
  const [micBusy, setMicBusy] = useState(false);
  // Back on the photo or read-back screen asks before the visit is thrown away.
  const [askDiscard, setAskDiscard] = useState(false);
  // The account screen was put off for this session because the backup could not be reached; it asks again on next open.
  const [gatePutOff, setGatePutOff] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The unclear medicine name being compared with the paper, if the check sheet is open. */
  const [checking, setChecking] = useState<{ visitId: string; medicineId: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  /** The dose just marked taken, offered back with Undo for a few seconds. */
  const [lastTaken, setLastTaken] = useState<{ key: string; name: string } | null>(null);
  const lastTakenTimer = useRef<number | undefined>(undefined);
  const onTaken = (dose: Dose) => {
    void data.markTaken(dose);
    setLastTaken({ key: dose.key, name: medicineLabel(dose.medicine) });
    window.clearTimeout(lastTakenTimer.current);
    lastTakenTimer.current = window.setTimeout(() => setLastTaken(null), 8000);
  };
  const undoTaken = lastTaken
    ? {
        label: lastTaken.name,
        onUndo: () => {
          window.clearTimeout(lastTakenTimer.current);
          void data.unmarkTaken(lastTaken.key);
          setLastTaken(null);
        },
      }
    : null;

  const recorder = useRef<Recorder | null>(null);
  // What to do with the recording once it stops (consultation or answer).
  const onRecorded = useRef<((result: RecordingResult) => void) | null>(null);
  // The consultation recording, transcribing in the background while the photo is taken.
  const pending = useRef<{ heard: Promise<TranscribeResult>; wav: Blob } | null>(null);
  const attempts = useRef(0);
  const viewRef = useRef<View>(view);
  // Async steps check this before moving on, in case the user has left the screen.
  const currentView = () => viewRef.current.name;

  /** Changes screen. Going deeper slides in, going back slides out, tabs cross-fade. */
  const go = useCallback((next: View, motion: Motion = "push") => {
    viewRef.current = next;
    setAskDiscard(false);
    startTransition(() => {
      if (motion !== "none") addTransitionType(motion);
      setViewState(next);
    });
  }, []);

  const uiLang: LanguageCode = settings.language ?? "en-IN";
  // One phone, one language: everyone on this phone reads and hears the
  // language chosen at set-up, because the phone holder is the one reading.
  // (Someone using their own phone sets their own language there.)
  const personFor = useCallback((id: string) => people.find((p) => p.id === id) ?? null, [people]);
  // Family history already on this phone: blood relatives' own illnesses (worked out each time, never stored).
  const kinFor = (person: Person | null) =>
    person ? kinHistory(person, people, data.backgrounds, (settings.ownerId ? personFor(settings.ownerId) : null)?.sex ?? null) : [];

  // No family on this phone yet: set one up first.
  useEffect(() => {
    if (!ready) return;
    if (!settings.ownerId) router.replace("/start");
    else if (viewRef.current.name === "loading") go(firstView(settings.ownerId), "fade");
  }, [go, ready, router, settings.ownerId]);

  // Keep "now" fresh so the next dose updates while the app is open.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Stop the microphone and any speech if the app unmounts.
  useEffect(
    () => () => {
      recorder.current?.cancel();
      player.stop();
    },
    [],
  );

  const goHome = useCallback(() => {
    recorder.current?.cancel();
    recorder.current = null;
    pending.current = null;
    attempts.current = 0;
    saving.current = false;
    setAskDiscard(false);
    player.stop();
    go({ name: "home" }, "pop");
  }, [go]);

  const showProblem = useCallback(
    (err: unknown) => {
      const code = err instanceof ApiError ? err.code : "upstream_error";
      if (code === "key_not_set") {
        setLive(false);
        setNotice(t(uiLang, "keyNotSet"));
        go({ name: "home" }, "pop");
        return;
      }
      const message: StringKey =
        code === "rate_limited"
          ? "rateLimited"
          : code === "budget_exhausted"
            ? "budgetUsed"
            : code === "upstream_quota"
              ? "creditsUsed"
              : code === "offline"
                ? "offline"
                : "somethingWrong";
      go({ name: "problem", message, canRetry: code !== "budget_exhausted" && code !== "upstream_quota" }, "fade");
    },
    [go, setLive, uiLang],
  );

  const askAgain = useCallback(
    (reason: RetryReason) => {
      attempts.current += 1;
      go({ name: "retry", attempts: attempts.current, reason }, "fade");
      // The doctor is holding the phone at this point: ask in English.
      void say(t("en-IN", reason === "unheard" ? "say.couldNotHear" : "say.notConsultation"), "en-IN");
    },
    [go, say],
  );
  const couldNotHear = useCallback(() => askAgain("unheard"), [askAgain]);

  const showConfirm = useCallback(
    (draft: Draft) => {
      saving.current = false;
      go({ name: "confirm", draft }, "fade");
      const lang = uiLang;
      void say(readbackText(draft.plan, lang), lang);
    },
    [go, say, uiLang],
  );

  // ----- Recording -----

  const stopRecording = useCallback(async () => {
    const rec = recorder.current;
    if (!rec) return;
    recorder.current = null;
    const result = await rec.stop();
    const handle = onRecorded.current;
    onRecorded.current = null;
    handle?.(result);
  }, []);

  const beginRecording = useCallback(
    async (limits: { maxSec: number; silenceSec: number }, instruction: StringKey, handle: (r: RecordingResult) => void) => {
      if (!recordingSupported()) {
        go({ name: "problem", message: "noMicSupport", canRetry: false }, "fade");
        return;
      }
      player.stop(); // never record while the app is speaking
      const rec = new Recorder();
      recorder.current = rec;
      onRecorded.current = handle;
      meter.reset();
      // Into the dark stage with a fade, not a slide: a lateral flash from white to dark is harsh.
      go({ name: "listening", maxSec: limits.maxSec, instruction }, "fade");
      try {
        await rec.start({
          ...limits,
          onLevel: (l, e) => meter.set(l, e),
          onAutoStop: () => void stopRecording(),
        });
      } catch {
        recorder.current = null;
        onRecorded.current = null;
        go({ name: "problem", message: "micBlocked", canRetry: true }, "fade");
      }
    },
    [go, meter, stopRecording],
  );

  /**
   * After speaking: start transcribing straight away, and ask for the
   * prescription photo while that runs.
   */
  const handleConsultation = useCallback(
    (result: RecordingResult) => {
      if (!result.speechDetected || result.durationSec < 1) return couldNotHear();
      const heard = transcribe(result.wav);
      heard.catch(() => undefined); // handled when awaited
      pending.current = { heard, wav: result.wav };
      go({ name: "photo", sample: false, photoOnly: false }, "fade");
    },
    [couldNotHear, go],
  );

  /**
   * Builds the plan from speech, the photo, or both. The photo's medicine names
   * are matched against what was said (src/lib/prescription.ts).
   */
  const finishWithPhoto = useCallback(
    async (file: File | null, personId: string) => {
      const spoken = pending.current;
      pending.current = null;
      go({ name: "processing" }, "fade");
      const lang = uiLang;
      try {
        // Read the photo in parallel. If reading fails, carry on with speech alone.
        const photoTask = file
          ? prepareImage(file).then(async (jpeg) => ({ jpeg, reading: await readPrescription(jpeg) }))
          : Promise.resolve(null);
        const photo = spoken ? photoTask.catch(() => null) : photoTask;
        const newId = () => crypto.randomUUID();

        if (!spoken) {
          const result = await photo;
          if (currentView() !== "processing") return;
          if (!result || result.reading.medicines.length === 0) {
            go({ name: "problem", message: "photoUnreadable", canRetry: false }, "fade");
            return;
          }
          attempts.current = 0;
          showConfirm({
            personId,
            plan: planFromPhoto(result.reading.medicines, result.reading.diagnosis, newId),
            transcript: "",
            english: "",
            audio: null,
            photo: result.jpeg,
            createdAt: Date.now(),
            sample: false,
          });
          return;
        }

        const heard = await spoken.heard;
        if (currentView() !== "processing") return;
        if (wordCount(heard.transcript) < 3) return couldNotHear();
        const [extracted, result] = await Promise.all([
          extract({ transcript: heard.transcript, english: heard.english, language: lang }),
          photo,
        ]);
        if (currentView() !== "processing") return;
        const { plan, isConsultation } = extracted;
        if (!isConsultation || (plan.medicines.length === 0 && !plan.problem)) return askAgain("notConsultation");
        attempts.current = 0;
        showConfirm({
          personId,
          plan: result ? mergePhoto(plan, result.reading.medicines, newId) : plan,
          transcript: heard.transcript,
          english: heard.english,
          audio: spoken.wav,
          photo: result?.jpeg ?? null,
          createdAt: Date.now(),
          sample: false,
        });
      } catch (err) {
        showProblem(err);
      }
    },
    [askAgain, couldNotHear, go, showConfirm, showProblem, uiLang],
  );

  const startConsultation = useCallback(
    () => beginRecording(CONSULT, "listeningSteps", handleConsultation),
    [beginRecording, handleConsultation],
  );

  // ----- Confirm, by voice -----

  const askWhatToChange = useCallback(
    (draft: Draft) => {
      go({ name: "fix", draft });
      const lang = uiLang;
      void say(t(lang, "say.whatToChange"), lang);
    },
    [go, say, uiLang],
  );

  // Declared below; referenced here through a ref to avoid a dependency cycle.
  const confirmRef = useRef<(draft: Draft) => void>(() => undefined);

  /** Handles a spoken "yes", "no" or correction. Only the mentioned field changes. */
  const handleAnswer = useCallback(
    async (draft: Draft, result: RecordingResult) => {
      const lang = uiLang;
      const backToConfirm = () => {
        go({ name: "confirm", draft }, "fade");
        void say(t(lang, "say.couldNotHear"), lang);
      };
      if (!result.speechDetected || result.durationSec < 0.5) return backToConfirm();
      go({ name: "processing", patient: true }, "fade");
      try {
        const heard = await transcribe(result.wav);
        if (currentView() !== "processing") return;
        if (!heard.transcript.trim()) return backToConfirm();
        const answer = await revise({ plan: draft.plan, reply: heard.transcript, replyEnglish: heard.english, language: lang });
        if (currentView() !== "processing") return;
        if (answer.intent === "confirm") confirmRef.current(draft);
        else if (answer.intent === "change") showConfirm({ ...draft, plan: answer.plan });
        else if (answer.intent === "reject") askWhatToChange(draft);
        else backToConfirm();
      } catch (err) {
        showProblem(err);
      }
    },
    [askWhatToChange, go, say, showConfirm, showProblem, uiLang],
  );

  const startAnswer = useCallback(
    (draft: Draft, instruction: StringKey) => {
      player.unlock();
      void beginRecording(ANSWER, instruction, (r) => void handleAnswer(draft, r));
    },
    [beginRecording, handleAnswer],
  );

  /** Sample mode: play the recorded patient reply, then read back the corrected plan. */
  const simulateCorrection = useCallback(
    async (draft: Draft) => {
      player.unlock();
      go({ name: "sampleListening" }, "fade");
      await player.play(SAMPLE_REPLY_AUDIO);
      if (currentView() !== "sampleListening") return;
      showConfirm({ ...draft, plan: samplePlanCorrected(uiLang) });
    },
    [go, showConfirm, uiLang],
  );

  // ----- Sample consultation -----

  const startSample = useCallback(async () => {
    attempts.current = 0;
    go({ name: "sampleListening" }, "fade");
    await player.play(SAMPLE_DOCTOR_AUDIO);
    if (currentView() !== "sampleListening") return;
    go({ name: "photo", sample: true, photoOnly: false }, "fade");
  }, [go]);

  /** Done on the sample recording: move on even if the audio has not started yet. */
  const skipSample = useCallback(() => {
    player.stop();
    if (currentView() === "sampleListening") go({ name: "photo", sample: true, photoOnly: false }, "fade");
  }, [go]);

  /** Sample mode: "read" the bundled sample prescription, then read back. */
  const finishSample = useCallback(
    async (personId: string) => {
      go({ name: "processing" }, "fade");
      await delay(1200);
      if (currentView() !== "processing") return;
      showConfirm({
        personId,
        plan: samplePlan(uiLang),
        transcript: SAMPLE_DOCTOR_TEXT,
        english: "",
        audio: null,
        photo: null,
        createdAt: Date.now(),
        sample: true,
      });
    },
    [go, showConfirm, uiLang],
  );

  // ----- Taps -----

  // The person is fixed when the visit starts; switching later cannot move it.
  const [visitFor, setVisitFor] = useState<string | null>(null);

  const onMic = useCallback(async () => {
    // Must run inside the tap, before any await, so iPhone allows sound later.
    player.unlock();
    setNotice(null);
    setVisitFor(activePerson?.id ?? null);
    // A tap before the server has said whether live speech is on waits for the answer,
    // so a real consultation is never replaced by the sample.
    let isLive = live;
    if (!liveKnown) {
      setMicBusy(true);
      try {
        isLive = await fetchLiveAvailable();
      } finally {
        setMicBusy(false);
      }
      setLive(isLive);
    }
    if (isLive) void startConsultation();
    else void startSample();
  }, [activePerson, live, liveKnown, setLive, startConsultation, startSample]);

  const onSample = useCallback(() => {
    player.unlock();
    setVisitFor(activePerson?.id ?? null);
    void startSample();
  }, [activePerson, startSample]);

  const onConfirmYes = useCallback(
    async (draft: Draft) => {
      if (saving.current) return;
      saving.current = true;
      setSavingNow(true);
      player.stop();
      const lang = uiLang;
      try {
        const visit: Visit = {
          id: draft.sample ? sampleVisitId(draft.personId) : crypto.randomUUID(),
          personId: draft.personId,
          createdAt: draft.createdAt,
          plan: draft.plan,
          // For someone whose language is English, only the English is kept: nothing they read is in another language.
          transcript: lang === "en-IN" && draft.english ? draft.english : draft.transcript,
          english: draft.english,
          language: lang,
          audio: draft.audio ? await draft.audio.arrayBuffer() : null,
          audioType: draft.audio?.type ?? null,
          audioUrl: draft.sample ? SAMPLE_DOCTOR_AUDIO : undefined,
          photo: draft.photo ? await draft.photo.arrayBuffer() : null,
          photoType: draft.photo?.type ?? null,
          photoUrl: draft.sample ? SAMPLE_PRESCRIPTION_IMAGE : undefined,
          sample: draft.sample,
        };
        await data.saveVisit(visit);
        go({ name: "summary", visitId: visit.id, justSaved: true }, "fade");
        void player.chime().then(() => say(t(lang, "say.saved"), lang));
      } catch (err) {
        saving.current = false;
        showProblem(err);
      } finally {
        setSavingNow(false);
      }
    },
    [data, go, say, showProblem, uiLang],
  );
  useEffect(() => {
    confirmRef.current = (draft) => void onConfirmYes(draft);
  }, [onConfirmYes]);

  // Another person's card cross-fades in as a whole (the screen stays where it is).
  const onPickPerson = useCallback(
    (id: string) =>
      startTransition(() => {
        addTransitionType("person");
        void data.updateSettings({ activePersonId: id });
      }),
    [data],
  );

  const onSavePerson = useCallback(
    async (input: PersonInput, existing: Person | null, from: "doctor" | "settings" | "home") => {
      const fresh = makePerson(input, Date.now(), existing?.id);
      // An edit keeps who they are to the phone holder, whether they are a sample, and when they were added.
      const person: Person = existing
        ? { ...fresh, relation: existing.relation === "self" ? "self" : input.relation, sample: existing.sample, createdAt: existing.createdAt }
        : fresh;
      await data.savePerson(person);
      if (!existing) await data.updateSettings({ activePersonId: person.id });
      go({ name: from }, "pop");
    },
    [data, go],
  );

  const onClearEverything = useCallback(async () => {
    await data.clearEverything();
    router.replace("/start");
  }, [data, router]);

  /** Signs out of the family's account; the records leave this phone, so onboarding comes next. */
  const onSignOutAndClear = useCallback(async () => {
    const code = await data.signOutAndClear();
    if (!code) router.replace("/start");
    return code;
  }, [data, router]);

  const onDeleteAccount = useCallback(async () => {
    const code = await data.deleteAccountAndClear();
    if (!code) router.replace("/start");
    return code;
  }, [data, router]);

  const onDropSample = useCallback(async () => {
    const next = await data.dropSampleFamily();
    if (!next.ownerId) router.replace("/start");
  }, [data, router]);

  const playVisitRecording = (visit: Visit) => {
    player.unlock();
    if (visit.audio && visit.audioType) void player.play(new Blob([visit.audio], { type: visit.audioType }));
    else if (visit.audioUrl) void player.play(visit.audioUrl);
  };

  // ----- Render -----

  const personId = visitFor ?? activePerson?.id ?? "";

  /*
   * Every screen is in exactly one language. Screens about one person (their
   * visit being recorded, the read-back, a saved visit, their visits and
   * medicines) use that person's language; Home, Settings and the person form
   * use the language chosen at set-up; the Doctor card is always English.
   * The title bar and tab bar follow the screen, so nothing mixes.
   */
  const screenLang: LanguageCode = (() => {
    switch (view.name) {
      case "doctor":
        return "en-IN";
      case "today":
      case "history":
        return uiLang;
      case "summary":
        return uiLang;
      case "confirm":
      case "fix":
        return uiLang;
      // The doctor holds the phone for these, so they are in English. The
      // patient's own spoken answer keeps the patient's language.
      case "listening":
        return view.instruction === "listeningSteps" ? "en-IN" : uiLang;
      case "processing":
        return view.patient ? uiLang : "en-IN";
      case "sampleListening":
      case "retry":
      case "problem":
      case "photo":
        return "en-IN";
      default:
        return uiLang;
    }
  })();
  const personVisits = activePerson ? visits.filter((v) => v.personId === activePerson.id) : [];
  const tab = TABS[view.name] ?? null;

  // Where the back button goes from this screen; null hides it.
  const backTo: View | "home" | null =
    view.name === "fix"
      ? { name: "confirm", draft: view.draft }
      : view.name === "person"
        ? { name: view.from }
        : view.name === "summary"
          ? view.justSaved
            ? null
            : { name: "history" }
          : view.name === "background"
            ? view.from === "home"
              ? "home"
              : { name: "settings" }
            : view.name === "papers"
              ? (view.back ?? { name: "background", personId: view.personId, from: "home" })
              : view.name === "paper"
                ? (view.back ?? { name: "papers", personId: view.personId })
                : view.name === "tests" || view.name === "test"
                  ? view.back
            : ["settings", "photo", "confirm", "retry", "problem"].includes(view.name)
            ? "home"
            : null;
  // Leaving the photo or read-back screen would lose the doctor's recording, so Back asks first.
  const discardable = view.name === "photo" || view.name === "confirm";
  const onBack =
    backTo === null ? null : discardable ? () => setAskDiscard(true) : backTo === "home" ? goHome : () => go(backTo, "pop");

  const hearDose = (dose: Dose) => {
    player.unlock();
    // Live: the whole instruction. The keyless demo has recordings of the short reminder only.
    void say(live ? medicineSentence(dose.medicine, uiLang) : reminderText(dose.medicine, uiLang), uiLang);
  };

  let content: React.ReactNode = null;
  let title: string | null = null;
  switch (view.name) {
    case "loading":
      content = <div className="app-loading" role="status" aria-label="Loading" />;
      break;
    case "home":
      content = (
        <HomeView
          lang={uiLang}
          micBusy={micBusy}
          people={people}
          active={activePerson}
          live={live}
          sampleMode={liveKnown && !live}
          notice={notice}
          visits={visits}
          taken={taken}
          meals={settings.meals}
          now={now}
          onPick={onPickPerson}
          onAdd={() => go({ name: "person", personId: null, from: "home" })}
          onMic={onMic}
          onSample={onSample}
          onTaken={onTaken}
          undoTaken={undoTaken}
          onHear={hearDose}
          onCheck={(visitId, medicineId) => setChecking({ visitId, medicineId })}
          onSettings={() => go({ name: "settings" })}
          history={activePerson ? progress(data.backgrounds.find((b) => b.personId === activePerson.id) ?? null) : null}
          onHistory={() => activePerson && go({ name: "background", personId: activePerson.id, from: "home" })}
        />
      );
      break;
    case "listening":
      content = (
        <ListeningView
          lang={screenLang}
          person={personFor(personId)}
          meter={meter}
          maxSec={view.maxSec}
          instruction={view.instruction}
          onDone={() => void stopRecording()}
        />
      );
      break;
    case "sampleListening":
      content = <SampleListeningView lang={screenLang} person={personFor(personId)} onSkip={skipSample} />;
      break;
    case "processing":
      content = <ProcessingView lang={screenLang} />;
      break;
    case "retry":
      content = (
        <RetryView
          lang={screenLang}
          attempts={view.attempts}
          reason={view.reason}
          onRetry={onMic}
          onPhotoOnly={
            live
              ? () => {
                  pending.current = null;
                  go({ name: "photo", sample: false, photoOnly: true });
                }
              : null
          }
        />
      );
      break;
    case "problem":
      content = (
        <ProblemView lang={screenLang} message={view.message} canRetry={view.canRetry} onRetry={onMic} onHome={goHome} />
      );
      break;
    case "confirm": {
      const draft = view.draft;
      const lang = uiLang;
      content = (
        <ConfirmView
          lang={lang}
          saving={savingNow}
          draft={draft}
          person={personFor(draft.personId)}
          tone={personTone(people, draft.personId)}
          speaking={speaking}
          onHearAgain={() => void say(readbackText(draft.plan, lang), lang)}
          onYes={() => void onConfirmYes(draft)}
          onChange={() => askWhatToChange(draft)}
          removed={view.removed?.medicine ?? null}
          onRemove={(id) => {
            const index = draft.plan.medicines.findIndex((m) => m.id === id);
            if (index < 0) return;
            go(
              {
                name: "confirm",
                draft: { ...draft, plan: { ...draft.plan, medicines: flagSimilar(draft.plan.medicines.filter((m) => m.id !== id)) } },
                removed: { medicine: draft.plan.medicines[index], index },
              },
              "edit",
            );
          }}
          onUndo={() => {
            const back = view.removed;
            if (!back) return;
            const medicines = [...draft.plan.medicines];
            medicines.splice(back.index, 0, back.medicine);
            go({ name: "confirm", draft: { ...draft, plan: { ...draft.plan, medicines: flagSimilar(medicines) } } }, "edit");
          }}
          onPick={(id, c) =>
            go(
              {
                name: "confirm",
                draft: {
                  ...draft,
                  plan: { ...draft.plan, medicines: flagSimilar(draft.plan.medicines.map((m) => (m.id === id ? pickCandidate(m, c) : m))) },
                },
              },
              "none",
            )
          }
        />
      );
      break;
    }
    case "photo":
      content = (
        <PhotoView
          lang={screenLang}
          person={personFor(personId)}
          tone={personTone(people, personId)}
          sample={view.sample}
          photoOnly={view.photoOnly}
          onPhoto={(file) => void finishWithPhoto(file, personId)}
          onSkip={() => void finishWithPhoto(null, personId)}
          onUseSample={() => void finishSample(personId)}
        />
      );
      break;
    case "fix": {
      const draft = view.draft;
      content = (
        <FixView
          lang={uiLang}
          sample={draft.sample || !live}
          onSpeak={() => startAnswer(draft, "whatToChange")}
          onSimulate={() => void simulateCorrection(draft)}
        />
      );
      break;
    }
    case "summary": {
      const visit = visits.find((v) => v.id === view.visitId);
      content = visit ? (
        <SummaryView
          lang={uiLang}
          visit={visit}
          person={personFor(visit.personId)}
          justSaved={view.justSaved}
          now={now}
          speaking={speaking}
          onHearAgain={() => void say(readbackText(visit.plan, uiLang), uiLang)}
          onPlayRecording={visit.audio || visit.audioUrl ? () => playVisitRecording(visit) : null}
          onDoctorCard={() => go({ name: "doctor" }, "fade")}
          onHome={goHome}
          onCheck={(medicineId) => setChecking({ visitId: visit.id, medicineId })}
        />
      ) : null;
      break;
    }
    case "history":
      title = t(screenLang, "tab.records");
      content = (
        <HistoryView
          lang={screenLang}
          visits={personVisits}
          onOpen={(id) => go({ name: "summary", visitId: id, justSaved: false })}
          testReports={activePerson ? checkedTestPapers(data.papers, activePerson.id) : 0}
          onTests={() => activePerson && go({ name: "tests", personId: activePerson.id, back: { name: "history" } })}
          papers={activePerson ? data.papers.filter((p) => p.personId === activePerson.id).length : 0}
          onPapers={activePerson ? () => go({ name: "papers", personId: activePerson.id, back: { name: "history" } }) : undefined}
        />
      );
      break;
    case "doctor":
      title = t(screenLang, "tab.doctor");
      content = (
        <DoctorCardView
          person={activePerson}
          visits={personVisits}
          background={activePerson ? (data.backgrounds.find((b) => b.personId === activePerson.id) ?? null) : null}
          papers={activePerson ? data.papers.filter((p) => p.personId === activePerson.id) : []}
          now={now}
          onPlay={playVisitRecording}
          holder={settings.ownerId ? personFor(settings.ownerId) : null}
          kin={kinFor(activePerson)}
        />
      );
      break;
    case "person": {
      const existing = view.personId ? personFor(view.personId) : null;
      const from = view.from;
      title = existing ? t(screenLang, "editPerson") : t(screenLang, "addPerson");
      content = (
        <PersonView
          lang={uiLang}
          person={existing}
          canRemove={!!existing && existing.id !== settings.ownerId}
          holder={settings.ownerId ? personFor(settings.ownerId) : null}
          onHistory={existing ? () => go({ name: "background", personId: existing.id, from: from === "settings" ? "settings" : "home" }) : null}
          onSave={(input) => void onSavePerson(input, existing, from)}
          onInterview={async (input) => {
            // Saved first, exactly as "Save details" would; then straight into their interview.
            const person = makePerson(input, Date.now());
            await data.savePerson(person);
            await data.updateSettings({ activePersonId: person.id });
            go({ name: "interview", personId: person.id, only: null });
          }}
          onRemove={async () => {
            if (!existing) return;
            await data.removePerson(existing.id);
            if (settings.activePersonId === existing.id) await data.updateSettings({ activePersonId: settings.ownerId });
            go({ name: from }, "pop");
          }}
        />
      );
      break;
    }
    case "background": {
      const who = personFor(view.personId);
      title = t(screenLang, "hx.title");
      content = who ? (
        <BackgroundHub
          lang={uiLang}
          person={who}
          bg={data.backgrounds.find((b) => b.personId === who.id) ?? null}
          papers={data.papers.filter((p) => p.personId === who.id).length}
          onPapers={() => go({ name: "papers", personId: who.id })}
          onStart={(only) => go({ name: "interview", personId: who.id, only })}
          onDelete={async () => {
            await data.deleteBackground(who.id);
            go({ name: "background", personId: who.id, from: view.from }, "none");
          }}
        />
      ) : null;
      break;
    }
    case "interview": {
      const who = personFor(view.personId);
      const owner = settings.ownerId ? personFor(settings.ownerId) : null;
      content = who ? (
        <InterviewFlow
          key={`${who.id}:${view.only ?? "all"}`}
          lang={uiLang}
          person={who}
          ownerName={owner && owner.id !== who.id ? owner.name : null}
          answerer={defaultAnswerer(who, owner?.name ?? null, who.id === settings.ownerId, now, data.backgrounds.find((b) => b.personId === who.id) ?? null)}
          initial={data.backgrounds.find((b) => b.personId === who.id) ?? emptyBackground(who.id, now)}
          only={view.only}
          live={live}
          meter={meter}
          kin={kinFor(who)}
          holderRole={owner && owner.id !== who.id ? holderRole(who, owner.sex) : null}
          onSave={(bg) => void data.saveBackground(bg)}
          onClose={() => go({ name: "background", personId: who.id, from: "home" }, "pop")}
          onPapers={() => go({ name: "papers", personId: who.id })}
          onSeeCard={() => {
            void data.updateSettings({ activePersonId: who.id });
            go({ name: "doctor" }, "fade");
          }}
        />
      ) : null;
      break;
    }
    case "papers": {
      const who = personFor(view.personId);
      title = t(screenLang, "pp.title");
      content = who ? (
        <PapersView
          lang={uiLang}
          person={who}
          papers={data.papers.filter((p) => p.personId === who.id)}
          live={live}
          memoryOnly={data.memoryOnly}
          onAdd={async (files) => {
            const added: Paper[] = [];
            const problems: AddProblem[] = [];
            for (const file of files) {
              const result = await data.addPaper(who.id, file);
              if (typeof result === "string") problems.push(result);
              else added.push(result);
            }
            return { added, problems };
          }}
          onOpen={(paperId) => go({ name: "paper", personId: who.id, paperId, back: view })}
          testReports={checkedTestPapers(data.papers, who.id)}
          onTests={() => go({ name: "tests", personId: who.id, back: view })}
        />
      ) : null;
      break;
    }
    case "paper": {
      const who = personFor(view.personId);
      const paper = data.papers.find((p) => p.id === view.paperId);
      title = t(screenLang, "pp.title");
      content =
        who && paper ? (
          <PaperView
            key={paper.id}
            lang={uiLang}
            person={who}
            paper={paper}
            live={live}
            bg={data.backgrounds.find((b) => b.personId === who.id) ?? null}
            onAddPage={async (file) => {
              const result = await data.addPage(paper.id, file);
              return typeof result === "string" ? result : null;
            }}
            onRetry={() => void data.retry(paper.id)}
            onConfirm={(kind, date) => void data.confirm(paper.id, kind, date)}
            onTests={checkedTestPapers(data.papers, who.id) >= 2 ? () => go({ name: "tests", personId: who.id, back: view }) : null}
            onDelete={async () => {
              await data.removePaper(paper.id);
              go(view.back?.name === "papers" ? view.back : { name: "papers", personId: who.id }, "pop");
            }}
            onAddToHistory={(item) => {
              const bg = data.backgrounds.find((b) => b.personId === who.id) ?? emptyBackground(who.id, Date.now());
              void data.saveBackground(addSuggestion(bg, item, Date.now()));
            }}
          />
        ) : null;
      break;
    }
    case "tests": {
      const who = personFor(view.personId);
      title = t(screenLang, "lab.title");
      content = who ? (
        <TestsView
          lang={uiLang}
          person={who}
          papers={data.papers}
          onOpenTest={(testKey) => go({ name: "test", personId: who.id, testKey, back: view })}
          onOpenPaper={(paperId) => go({ name: "paper", personId: who.id, paperId, back: view })}
        />
      ) : null;
      break;
    }
    case "test": {
      const who = personFor(view.personId);
      title = t(screenLang, "lab.title");
      content = who ? (
        <TestView
          key={view.testKey}
          lang={uiLang}
          person={who}
          papers={data.papers}
          visits={visits}
          testKey={view.testKey}
          // Another test in the group replaces this one, so Back still goes to the list.
          onOpenTest={(testKey) => go({ name: "test", personId: who.id, testKey, back: view.back }, "fade")}
          onOpenPaper={(paperId) => go({ name: "paper", personId: who.id, paperId, back: view })}
        />
      ) : null;
      break;
    }
    case "settings":
      title = t(screenLang, "settingsTitle");
      content = (
        <SettingsView
          lang={uiLang}
          people={people}
          sampleFamily={settings.sampleFamily}
          onLanguage={(code) => void data.setPhoneLanguage(code)}
          onEditPerson={(id) => go({ name: "person", personId: id, from: "settings" })}
          onAddPerson={() => go({ name: "person", personId: null, from: "settings" })}
          onDropSample={() => void onDropSample()}
          onClearEverything={() => void onClearEverything()}
          onSignOutAndClear={onSignOutAndClear}
          onDeleteAccount={onDeleteAccount}
          cloud={data.cloud}
        />
      );
      break;
    case "today":
      title = t(screenLang, "tab.medicines");
      content = (
        <TodayView
          lang={uiLang}
          visits={personVisits}
          taken={taken}
          meals={settings.meals}
          now={now}
          onHear={hearDose}
          onTaken={onTaken}
          undoTaken={undoTaken}
          isJustTaken={data.isJustTaken}
          onCheck={(visitId, medicineId) => setChecking({ visitId, medicineId })}
        />
      );
      break;
  }

  const checkVisit = checking ? visits.find((v) => v.id === checking.visitId) : undefined;
  const checkMedicine = checkVisit?.plan.medicines.find((m) => m.id === checking?.medicineId);
  const checkSheet =
    checking && checkVisit && checkMedicine ? (
      <NameCheckSheet
        key={`${checking.visitId}:${checking.medicineId}`}
        lang={uiLang}
        visit={checkVisit}
        medicine={checkMedicine}
        onChecked={(checked) => void data.setNameChecked(checking.visitId, checking.medicineId, checked)}
        onClose={() => setChecking(null)}
      />
    ) : null;

  const dark = view.name === "listening" || view.name === "sampleListening";
  const tone = activePerson ? personTone(people, activePerson.id) : 0;

  // A family's own records need an account: until this phone is signed in (or
  // has chosen between its records and the account's), only this screen shows.
  // The sample family needs no account. When the backup can't be reached
  // (offline, or switched off), cloud status is "off" and the app works as usual.
  const cloudStatus = data.cloud.status.name;
  if (!gatePutOff && (cloudStatus === "signedOut" || cloudStatus === "needsChoice" || cloudStatus === "needsConsent") && people.some((p) => !p.sample)) {
    return (
      <div className={styles.app} lang={htmlLang(screenLang)} data-tone={tone}>
        <div className={styles.viewport}>
          <AppHeader lang={screenLang} title={t(screenLang, "onb.account")} onBack={null} large />
          <main className={styles.body}>
            <CloudSection
              lang={uiLang}
              status={data.cloud.status}
              required
              onSignIn={data.cloud.signIn}
              onSyncNow={() => void data.cloud.syncNow()}
              onReplace={() => void data.cloud.replaceWithBackup()}
              onSignOut={() => void data.cloud.signOut()}
              onSignOutAndClear={onSignOutAndClear}
              onDeleteAccount={onDeleteAccount}
              onAgree={data.cloud.agree}
              onContinueHere={() => setGatePutOff(true)}
            />
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.app} ${dark ? styles.dark : ""}`} lang={htmlLang(screenLang)} data-tone={tone} data-dark={dark ? "" : undefined}>
      <ViewTransition
        key={view.name}
        enter={{ push: "push", pop: "pop", fade: "fade", default: "none" }}
        exit={{ push: "push", pop: "pop", fade: "fade", default: "none" }}
        update={{ person: "fade", default: "none" }}
        default="none"
      >
        {/* The title bar moves with its screen, so a screen slides in whole rather than under a bar that has already changed. */}
        <div className={styles.viewport}>
          {(title || backTo) && (
            <AppHeader
              lang={screenLang}
              title={title}
              onBack={onBack}
              large={!!tab}
              person={
                view.name === "today" || view.name === "history" || view.name === "doctor" ? (
                  <PersonChip lang={screenLang} people={people} active={activePerson} onPick={onPickPerson} label={t(screenLang, "whoseCard")} />
                ) : null
              }
            />
          )}
          {askDiscard && discardable && (
            <div className={styles.discard} role="alertdialog" aria-labelledby="discard-q" lang={htmlLang(screenLang)}>
              <p id="discard-q" className={styles.discardQ}>
                {t(screenLang, "discardVisit")}
              </p>
              <div className={styles.discardActions}>
                <button type="button" className={styles.secondaryBtn} onClick={() => setAskDiscard(false)} autoFocus>
                  {t(screenLang, "keepVisit")}
                </button>
                <button type="button" className={styles.dangerBtn} onClick={goHome}>
                  {t(screenLang, "discard")}
                </button>
              </div>
            </div>
          )}
          {content}
        </div>
      </ViewTransition>
      {tab && (
        <TabBar
          lang={screenLang}
          current={tab}
          onSelect={(next) => {
            if (next !== tab) go({ name: next }, "fade");
          }}
        />
      )}
      {checkSheet}
    </div>
  );
}
