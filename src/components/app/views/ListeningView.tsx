import { useEffect, useRef, useState, ViewTransition } from "react";
import { t, type StringKey } from "@/i18n";
import { firstName } from "@/components/people/PersonSwitch";
import { formatClock } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import type { Person } from "@/lib/people";
import styles from "../app.module.css";
import { createMeter, type Meter } from "../meter";
import { Icon, L } from "../ui";

/**
 * Three rings that breathe with the voice. The level reaches the CSS through
 * a custom property set on the element (CSSOM, allowed by the strict CSP), and
 * only transform and opacity animate, so cheap phones keep up. The meter is
 * read outside React, so recording never re-renders the screen.
 * Without a live voice (the sample plays a recording) the rings breathe on their own.
 */
function Rings({ meter, live }: { meter: Meter; live: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!live) return;
    let smooth = 0;
    return meter.subscribe(({ level }) => {
      // Quiet speech should still move the rings; loud speech should not explode them.
      const target = Math.min(1, Math.sqrt(level) * 2.4);
      smooth = smooth * 0.4 + target * 0.6;
      ref.current?.style.setProperty("--level", smooth.toFixed(3));
    });
  }, [meter, live]);
  return (
    <div ref={ref} className={live ? styles.rings : styles.ringsAuto} aria-hidden="true">
      <span className={styles.ring3} />
      <span className={styles.ring2} />
      <span className={styles.ring1} />
      <ViewTransition name="speak-orb" share={{ fade: "orb-morph", default: "none" }} default="none">
        <span className={styles.ringCore}>
          <Icon name="mic" size={44} />
        </span>
      </ViewTransition>
    </div>
  );
}

/** Time used out of the limit, as a bar that grows with transform only. */
function TimeBar({ meter, maxSec }: { meter: Meter; maxSec: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let shown = -1;
    return meter.subscribe(({ elapsed }) => {
      const el = ref.current;
      if (!el) return;
      el.style.setProperty("--done", String(Math.min(1, elapsed / maxSec)));
      const whole = Math.round(elapsed);
      if (whole !== shown) {
        shown = whole;
        el.setAttribute("aria-valuenow", String(whole));
      }
    });
  }, [meter, maxSec]);
  return (
    <div ref={ref} className={styles.timeBar} role="progressbar" aria-valuemin={0} aria-valuemax={maxSec} aria-valuenow={0}>
      <span className={styles.timeFill} />
    </div>
  );
}

/** The clock, updated only when the whole second changes. */
function Clock({ meter }: { meter: Meter }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let shown = "";
    return meter.subscribe(({ elapsed }) => {
      const text = formatClock(elapsed);
      if (text !== shown && ref.current) {
        shown = text;
        ref.current.textContent = text;
      }
    });
  }, [meter]);
  return <span ref={ref}>{formatClock(0)}</span>;
}

function Stage({
  lang,
  person,
  heading,
  meter,
  live,
  maxSec,
  instruction,
  note,
  onDone,
}: {
  lang: LanguageCode;
  person: Person | null;
  heading: StringKey;
  meter: Meter;
  /** A live voice drives the rings; otherwise they breathe on their own. */
  live: boolean;
  maxSec: number | null;
  instruction: StringKey;
  /** A small line under the instruction (the sample: the mic stays off). */
  note?: StringKey;
  onDone: () => void;
}) {
  return (
    <>
      <div className={styles.stage}>
        {person && <p className={styles.stageFor}>{t(lang, "forPerson", { name: firstName(person.name) })}</p>}
        {/* Announced once; the clock below is hidden from screen readers so it is not read every second. */}
        <div role="status" aria-live="polite" className={styles.stageHeading}>
          <L lang={lang} k={heading} big />
        </div>
        <Rings meter={meter} live={live} />
        <p className={styles.timer} aria-hidden="true">
          <Clock meter={meter} />
          {maxSec !== null && <span className={styles.timerMax}> / {formatClock(maxSec)}</span>}
        </p>
        {maxSec !== null && <TimeBar meter={meter} maxSec={maxSec} />}
        <p className={styles.instruction} lang={htmlLang(lang)}>
          {t(lang, instruction)}
        </p>
        {note && <p className={styles.stageNote}>{t(lang, note)}</p>}
      </div>
      <div className={styles.footer}>
        <button type="button" className={styles.doneBtn} onClick={onDone}>
          <Icon name="check" size={26} />
          <L lang={lang} k="done" big />
        </button>
      </div>
    </>
  );
}

export function ListeningView({
  lang,
  person,
  meter,
  maxSec,
  instruction,
  onDone,
}: {
  lang: LanguageCode;
  person: Person | null;
  meter: Meter;
  maxSec: number;
  instruction: StringKey;
  onDone: () => void;
}) {
  return (
    <Stage
      lang={lang}
      person={person}
      heading="listening"
      meter={meter}
      live
      maxSec={maxSec}
      instruction={instruction}
      onDone={onDone}
    />
  );
}

/** Plays the sample doctor recording while showing the listening screen. */
export function SampleListeningView({ lang, person, onSkip }: { lang: LanguageCode; person: Person | null; onSkip: () => void }) {
  const [meter] = useState(createMeter);
  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => meter.set(0, (Date.now() - started) / 1000), 250);
    return () => window.clearInterval(id);
  }, [meter]);
  return (
    <Stage
      lang={lang}
      person={person}
      heading="handToDoctor"
      meter={meter}
      live={false}
      maxSec={null}
      instruction="listeningSteps"
      note="sampleMicOff"
      onDone={onSkip}
    />
  );
}
