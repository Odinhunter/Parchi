"use client";

import { useEffect, useRef } from "react";
import { t, type StringKey } from "@/i18n";
import type { LanguageCode } from "@/lib/languages";
import type { Meter } from "../meter";
import { both, Icon } from "../ui";
import styles from "./interview.module.css";

export type Mic = "idle" | "listening" | "thinking";

const BARS = 23;

/**
 * The interview's voice control: a row of bars that follow the live voice
 * level while listening (and ripple while an answer is being noted), the
 * Speak button under them, and one line saying what to do now. The level is
 * written straight to a CSS custom property (see meter.ts), so the bars move
 * without re-rendering React.
 */
export function SpeakControl({
  lang,
  mic,
  meter,
  onTap,
  hint,
  quiet = false,
}: {
  lang: LanguageCode;
  mic: Mic;
  meter: Meter;
  onTap: () => void;
  /** What to do now, when idle. */
  hint: StringKey;
  /** On the review screen Speak is not the main action, so it is drawn as an outline. */
  quiet?: boolean;
}) {
  const wavesRef = useRef<HTMLDivElement | null>(null);
  useEffect(
    () =>
      meter.subscribe(({ level }) => {
        wavesRef.current?.style.setProperty("--level", String(Math.min(1, level * 12)));
      }),
    [meter],
  );

  const labelKey: StringKey = mic === "listening" ? "hx.finished" : mic === "thinking" ? "hx.thinking" : "hx.speak";
  const label = t(lang, labelKey);
  // The hints name the buttons with the buttons' own words, in every language.
  const words = { speak: t(lang, "hx.speak"), done: t(lang, "hx.finished") };
  const line = mic === "listening" ? t(lang, "hx.hintListening", words) : mic === "thinking" ? t(lang, "hx.hintThinking") : t(lang, hint, words);
  const state = mic === "listening" ? styles.wavesListening : mic === "thinking" ? styles.wavesThinking : "";

  return (
    <div className={quiet ? `${styles.speak} ${styles.speakQuiet}` : styles.speak}>
      <div ref={wavesRef} className={`${styles.waves} ${state}`} aria-hidden="true">
        {Array.from({ length: BARS }, (_, i) => (
          <span key={i} className={styles.vbar}>
            <span className={styles.vbarInner} />
          </span>
        ))}
      </div>
      <button
        type="button"
        className={`${quiet ? styles.speakBtnQuiet : styles.speakBtn} ${mic === "listening" ? styles.speakBtnOn : ""}`}
        onClick={onTap}
        disabled={mic === "thinking"}
        aria-label={both(lang, labelKey)}
      >
        <Icon name={mic === "listening" ? "check" : "mic"} size={24} />
        <span>{label}</span>
      </button>
      <p className={styles.speakHint} aria-live="polite">
        {line}
      </p>
    </div>
  );
}
