"use client";

import { useRouter } from "next/navigation";
import { addTransitionType, startTransition, useEffect, useState, ViewTransition } from "react";
import { t } from "@/i18n";
import { HandoverArt } from "@/components/art/HandoverArt";
import { Avatar } from "@/components/people/Avatar";
import { ImportRecordsButton } from "@/components/app/ImportRecordsButton";
import { CloudSignInForm } from "@/components/app/CloudSignInForm";
import { cloudAvailable, signIn, signOut, syncNow, type SignInMode } from "@/lib/client/cloud";
import type { Consent } from "@/lib/cloud/protocol";
import { PersonForm } from "@/components/people/PersonForm";
import { relationKey } from "@/lib/relations";
import { firstName } from "@/components/people/PersonSwitch";
import { player } from "@/lib/audio/player";
import { addSampleFamily, createProfile, hasProfile } from "@/lib/client/profile";
import { htmlLang, LANGUAGES, type LanguageCode } from "@/lib/languages";
import type { PersonInput } from "@/lib/people";
import sampleAudio from "@/lib/sample-audio.json";
import styles from "./onboarding.module.css";

type Step = "hello" | "you" | "family" | "account";
// With cloud backup on this server, a family's records need an account: the last step makes or opens it.
const orderFor = (cloudOn: boolean): Step[] => (cloudOn ? ["hello", "you", "family", "account"] : ["hello", "you", "family"]);

const sampleFiles = (sampleAudio as { files: Record<string, string> }).files;

/**
 * First run: hello (welcome and language together; each language greets you
 * in its own voice), you, the family, and (when this server has cloud backup)
 * the account the family's records are backed up to. The account is required
 * for a real family; "Try with a sample family" needs none and goes straight
 * into the app. If the backup can't be reached (offline), setup finishes on
 * the phone and the app asks for the account once it can.
 * On a new phone, "Already use Parchi? Sign in" brings the family from its
 * cloud backup (when this server has one); without cloud backup, a records
 * PDF from the old phone can be imported instead.
 */
export default function Onboarding() {
  const router = useRouter();
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [step, setStep] = useState<Step>("hello");
  const [language, setLanguage] = useState<LanguageCode>("en-IN");
  // The language whose greeting is playing, for the sound wave on its tile.
  const [speaking, setSpeaking] = useState<LanguageCode | null>(null);
  const [owner, setOwner] = useState<PersonInput | null>(null);
  const [family, setFamily] = useState<PersonInput[]>([]);
  const [formKey, setFormKey] = useState(0);
  // The add-a-person form opens on demand; the footer hides while it is open, so nothing covers it.
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  // Whether this server has cloud backup (sign in), or not (import a PDF instead).
  const [cloudOn, setCloudOn] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  // The family waiting for its account, and whether the health-history interview opens next.
  const [pending, setPending] = useState<{ people: PersonInput[]; interview: boolean } | null>(null);
  const ORDER = orderFor(cloudOn);

  useEffect(() => {
    let cancelled = false;
    void cloudAvailable().then((on) => {
      if (!cancelled) setCloudOn(on);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Signs in and brings the family from the backup; an empty backup signs out again. */
  const signInFromBackup = async (mode: SignInMode, email: string, password: string, consent: Consent | null, resetCode?: string) => {
    const signedIn = await signIn(mode === "reset" ? "reset" : "login", email, password, consent, resetCode);
    if (!signedIn.ok) return signedIn.code;
    const synced = await syncNow();
    if (!synced.ok) return synced.needsChoice ? "upstream_error" : synced.code;
    if (await hasProfile()) {
      router.replace("/app");
      return null;
    }
    await signOut();
    return "cloud.err.noFamily" as const;
  };

  // The app's code loads while onboarding is open, so finishing goes straight to a drawn home screen.
  useEffect(() => {
    router.prefetch("/app");
    void import("@/components/app/VoiceApp");
  }, [router]);

  // Someone who already set up goes straight to their card.
  useEffect(() => {
    let cancelled = false;
    void hasProfile().then((yes) => {
      if (cancelled) return;
      if (yes) router.replace("/app");
      else setChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => () => player.stop(), []);

  const go = (next: Step) => {
    const forward = ORDER.indexOf(next) > ORDER.indexOf(step);
    player.stop();
    startTransition(() => {
      addTransitionType(forward ? "push" : "pop");
      setStep(next);
    });
  };

  /** Choose a language: the screen switches to it and it says hello in its own voice. */
  const pickLanguage = (code: LanguageCode) => {
    player.unlock();
    setLanguage(code);
    const file = sampleFiles[`${code}|${t(code, "say.hello")}`];
    if (!file) return;
    setSpeaking(code);
    void player.play(file).finally(() => setSpeaking((now) => (now === code ? null : now)));
  };

  const trySample = async () => {
    setBusy(true);
    await addSampleFamily(language);
    router.replace("/app");
  };

  /** The health-history card: set up with just the phone holder and open the interview straight away. */
  const startInterview = async (you: PersonInput) => {
    if (cloudOn) {
      setOwner(you);
      setPending({ people: [], interview: true });
      go("account");
      return;
    }
    setBusy(true);
    await createProfile(language, you, []);
    router.replace("/app?interview=1");
  };

  const finish = async (people: PersonInput[]) => {
    if (!owner) return;
    if (cloudOn) {
      setPending({ people, interview: false });
      go("account");
      return;
    }
    setBusy(true);
    await createProfile(language, owner, people);
    router.replace("/app");
  };

  /** The backup can't be reached: set up on the phone; the app asks for the account once it can. */
  const finishOnPhone = async () => {
    if (!owner || !pending) return;
    setBusy(true);
    await createProfile(language, owner, pending.people);
    router.replace(pending.interview ? "/app?interview=1" : "/app");
  };

  /**
   * The account step: create the account (or sign in to one), then set up the
   * family on this phone and back it up. Signing in to an account that already
   * holds another family leaves the choice to the app's sign-in screen.
   */
  const saveWithAccount = async (mode: SignInMode, email: string, password: string, consent: Consent | null, resetCode?: string) => {
    if (!owner || !pending) return null;
    const signedIn = await signIn(mode, email, password, consent, resetCode);
    if (!signedIn.ok) return signedIn.code;
    setBusy(true);
    await createProfile(language, owner, pending.people);
    // A failed first backup is retried by the app (it shows "Sync failed" until it works).
    await syncNow();
    router.replace(pending.interview ? "/app?interview=1" : "/app");
    return null;
  };

  if (!checked) return <div className="app-loading" role="status" aria-label="Loading" />;

  const stepNumber = ORDER.indexOf(step);
  const back = step === "hello" ? null : step === "account" && pending?.interview ? "you" : ORDER[stepNumber - 1];

  let content: React.ReactNode;
  switch (step) {
    case "hello":
      content = (
        <div className={styles.hello}>
          <HandoverArt className={styles.art} />
          {/* Keyed by language, so the words cross-fade when another language is chosen. */}
          <div key={language} className={styles.helloWords}>
            <h1 className={styles.hero}>{t(language, "onb.welcome")}</h1>
          </div>
          <section className={styles.langPick} aria-labelledby="pick-lang">
            <h2 id="pick-lang" className={styles.langLabel}>
              {t(language, "onb.pickLanguage")}
            </h2>
            <ul className={styles.langGrid}>
              {LANGUAGES.map((l) => (
                <li key={l.code}>
                  <button
                    type="button"
                    className={language === l.code ? styles.langOn : styles.lang}
                    aria-pressed={language === l.code}
                    onClick={() => pickLanguage(l.code)}
                  >
                    <span className={styles.langNative} lang={l.html}>
                      {l.native}
                    </span>
                    <span className={speaking === l.code ? styles.waveOn : styles.wave} aria-hidden="true">
                      <span />
                      <span />
                      <span />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          {signingIn ? (
            <div className={styles.footerStack}>
              <CloudSignInForm
                lang={language}
                note={t(language, "onb.signInNote")}
                allowCreate={false}
                onCancel={() => setSigningIn(false)}
                onSubmit={signInFromBackup}
              />
            </div>
          ) : (
            <div className={styles.footerStack}>
              <button type="button" className={styles.primary} onClick={() => go("you")}>
                {t(language, "onb.start")}
              </button>
              <button type="button" className={styles.textBtn} onClick={() => void trySample()} disabled={busy}>
                {t(language, "onb.sample")}
              </button>
              {cloudOn ? (
                <button type="button" className={styles.textBtn} onClick={() => setSigningIn(true)} disabled={busy}>
                  {t(language, "onb.signIn")}
                </button>
              ) : (
                <ImportRecordsButton
                  lang={language}
                  className={styles.textBtn}
                  label={t(language, "onb.import")}
                  onMessage={setImportMessage}
                  onImported={() => router.replace("/app")}
                />
              )}
              {importMessage && (
                <p className={styles.privacy} role="status">
                  {importMessage}
                </p>
              )}
              <p className={styles.privacy}>{t(language, "onb.privacy")}</p>
            </div>
          )}
        </div>
      );
      break;
    case "you":
      content = (
        <div className={`${styles.step} ${styles.youStep}`}>
          <h1 className={styles.title}>{t(language, "onb.you")}</h1>
          <PersonForm
            lang={language}
            owner
            initial={null}
            language={language}
            submitLabel={t(language, "onb.next")}
            onSubmit={(input) => {
              setOwner(input);
              go("family");
            }}
            onInterview={busy ? undefined : (input) => void startInterview(input)}
          />
        </div>
      );
      break;
    case "family":
      content = (
        <div className={styles.step}>
          <h1 className={styles.title}>{t(language, "onb.family")}</h1>
          {/* The family as it grows: you first, then each person added. */}
          <ul className={styles.familyRow}>
            {owner && (
              <li className={styles.member}>
                <Avatar name={owner.name} tone={0} size="lg" />
                <span className={styles.memberName}>{firstName(owner.name)}</span>
                <span className={styles.memberMeta}>{t(language, "relation.self")}</span>
              </li>
            )}
            {family.map((p, i) => (
              <li key={`${p.name}-${i}`} className={styles.member}>
                <Avatar name={p.name} tone={i + 1} size="lg" />
                <span className={styles.memberName}>{firstName(p.name)}</span>
                <span className={styles.memberMeta}>{t(language, relationKey(p.relation, p.sex))}</span>
                <button
                  type="button"
                  className={styles.memberRemove}
                  aria-label={`${t(language, "removePerson")}: ${p.name}`}
                  onClick={() => setFamily((f) => f.filter((_, j) => j !== i))}
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                  </svg>
                </button>
              </li>
            ))}
            {!adding && (
              <li className={styles.member}>
                <button type="button" className={styles.addTile} onClick={() => setAdding(true)} aria-label={t(language, "addPerson")}>
                  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                  </svg>
                </button>
                <span className={styles.memberName}>{t(language, "addShort")}</span>
              </li>
            )}
          </ul>
          {adding && (
            <section className={styles.addCard} aria-label={t(language, "addPerson")}>
              <PersonForm
                key={formKey}
                lang={language}
                initial={null}
                language={language}
                holder={owner ? { name: owner.name, birthDate: owner.birthDate ?? null, birthYear: null } : null}
                submitLabel={t(language, "addPerson")}
                onSubmit={(input) => {
                  setFamily((f) => [...f, input]);
                  setFormKey((k) => k + 1);
                  setAdding(false);
                }}
                extra={
                  <button type="button" className={styles.textBtn} onClick={() => setAdding(false)}>
                    {t(language, "onb.cancel")}
                  </button>
                }
              />
            </section>
          )}
          {!adding && (
            <div className={styles.footerStack}>
              <button type="button" className={styles.primary} onClick={() => void finish(family)} disabled={busy}>
                {family.length === 0 ? t(language, "onb.justMe") : t(language, "onb.finish")}
              </button>
            </div>
          )}
        </div>
      );
      break;
    case "account":
      content = (
        <div className={styles.step}>
          <h1 className={styles.title}>{t(language, "onb.account")}</h1>
          <CloudSignInForm
            lang={language}
            note={t(language, "onb.accountNote")}
            allowCreate
            createFirst
            onSubmit={saveWithAccount}
            onContinueHere={() => void finishOnPhone()}
          />
        </div>
      );
      break;
  }

  // The header is part of each step, so it slides in with the step instead of popping in afterwards.
  const header =
    step === "hello" ? null : (
      <header className={styles.top}>
        <button type="button" className={styles.backBtn} onClick={() => back && go(back)} aria-label={t(language, "back")}>
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <p className={styles.progress} aria-live="polite">
          {t(language, "onb.step", { n: stepNumber + 1, total: ORDER.length })}
        </p>
        <span className={styles.dots} aria-hidden="true">
          {ORDER.map((s, i) => (
            <span key={s} className={i <= stepNumber ? styles.dotOn : styles.dot} />
          ))}
        </span>
      </header>
    );

  return (
    <div className={styles.shell} lang={htmlLang(language)}>
      <ViewTransition
        key={step}
        enter={{ push: "push", pop: "pop", default: "none" }}
        exit={{ push: "push", pop: "pop", default: "none" }}
        default="none"
      >
        <div className={styles.stepFrame}>
          {header}
          <main className={styles.body}>{content}</main>
        </div>
      </ViewTransition>
    </div>
  );
}
