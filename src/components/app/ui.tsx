import type { ReactNode } from "react";
import { caption, t, type StringKey } from "@/i18n";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import styles from "./app.module.css";

/** A label in the patient's language, with a small English line underneath for the doctor or carer. */
export function L({
  lang,
  k,
  vars,
  big = false,
}: {
  lang: LanguageCode;
  k: StringKey;
  vars?: Record<string, string | number>;
  big?: boolean;
}) {
  return (
    <span className={styles.label}>
      <span className={big ? styles.nativeBig : styles.native} lang={htmlLang(lang)}>
        {t(lang, k, vars)}
      </span>
      {/* Never shown: the English for screen readers and test tools that search in English. */}
      {lang !== "en-IN" && <span className={styles.srOnly}> ({caption(k, vars)})</span>}
    </span>
  );
}

/**
 * A control's accessible name in the screen language with the English after
 * it, e.g. "ले ली (Taken)": screen-reader users keep their language, and a
 * doctor, carer or test tool that searches in English still finds it.
 */
export function both(lang: LanguageCode, k: StringKey, vars?: Record<string, string | number>): string {
  const local = t(lang, k, vars);
  return lang === "en-IN" ? local : `${local} (${caption(k, vars)})`;
}

/** What "Taken" just did, with a few seconds to take it back (an accidental tap). */
export type TakenUndo = { label: string; onUndo: () => void } | null;

export function TakenUndoBar({ lang, undo }: { lang: LanguageCode; undo: TakenUndo }) {
  // The live region stays in place so screen readers announce the bar when it appears.
  return (
    <div role="status" className={styles.takenUndoSlot}>
      {undo && (
        <div className={styles.undo} lang={htmlLang(lang)}>
          <span>
            {/* Medicine names stay in English letters. */}
            {t(lang, "takenMedicine", { name: undo.label })}
          </span>
          <button type="button" className={styles.undoBtn} onClick={undo.onUndo} aria-label={`${both(lang, "undo")}: ${undo.label}`}>
            {t(lang, "undo")}
          </button>
        </div>
      )}
    </div>
  );
}

/** Solid dot: the doctor said it. Hollow dot: the patient (or someone else) said it. */
export function SourceDot({ doctor }: { doctor: boolean }) {
  return <span className={doctor ? styles.dotSolid : styles.dotHollow} aria-hidden="true" />;
}

/**
 * The amber "Please check" on an unclear medicine name. With onCheck it is a
 * button that opens the check sheet; once the family has compared the name
 * with the paper it turns into a quiet "Checked".
 */
export function CheckTag({ lang, checked = false, onCheck }: { lang: LanguageCode; checked?: boolean; onCheck?: () => void }) {
  const k = checked ? "checkedTag" : "pleaseCheck";
  const className = checked ? styles.checkedTag : styles.checkTag;
  if (!onCheck) {
    return (
      <span className={className}>
        <span lang={htmlLang(lang)}>{t(lang, k)}</span>
      </span>
    );
  }
  return (
    <button type="button" className={`${className} ${styles.checkTagBtn}`} onClick={onCheck} aria-haspopup="dialog" aria-label={both(lang, k)}>
      {checked && <Icon name="check" size={16} />}
      <span lang={htmlLang(lang)}>{t(lang, k)}</span>
      {!checked && <Icon name="chevron" size={16} />}
    </button>
  );
}

const PATHS: Record<string, ReactNode> = {
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </>
  ),
  speaker: (
    <>
      <path d="M4 10v4h4l5 4V6L8 10H4z" />
      <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  back: <path d="M15 5l-7 7 7 7" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  sunset: (
    <>
      <path d="M4 18h16M7 18a5 5 0 0 1 10 0" />
      <path d="M12 6v3M5.6 10.6l1.4 1.4M18.4 10.6L17 12" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  pill: (
    <>
      <path d="M10.5 3.5a5 5 0 0 1 7.07 7.07l-7 7a5 5 0 0 1-7.07-7.07z" />
      <path d="M7 10l7 7" />
    </>
  ),
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  doctor: (
    <>
      <path d="M6 3v6a4 4 0 0 0 8 0V3" />
      <path d="M10 13v3a4 4 0 0 0 8 0v-2" />
      <circle cx="18" cy="12" r="2" />
    </>
  ),
  play: <path d="M8 5v14l11-7z" />,
  camera: (
    <>
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  home: (
    <>
      <path d="M4 10.5L12 4l8 6.5V20h-5.5v-6h-5v6H4z" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <circle cx="9" cy="11" r="2.2" />
      <path d="M5.8 16.2a3.6 3.6 0 0 1 6.4 0M14.5 10h4M14.5 13.5h3" />
    </>
  ),
  visits: (
    <>
      <rect x="4" y="4" width="16" height="17" rx="2.5" />
      <path d="M8 2.5v3M16 2.5v3M4 9.5h16M8 13.5h3M8 17h6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  chevron: <path d="M9 5l7 7-7 7" />,
  phone: (
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.5L2.5 20h19z" />
      <path d="M12 10v4.5M12 17.5h.01" />
    </>
  ),
  noon: (
    <>
      <circle cx="12" cy="13" r="4" />
      <path d="M12 3v3M4.5 7.5l2 2M19.5 7.5l-2 2M3 17h2M19 17h2" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {PATHS[name]}
    </svg>
  );
}

export const TIMING_ICON = { morning: "sun", afternoon: "noon", evening: "sunset", night: "moon" } as const;

/**
 * The time of day as a coloured tile: a gold sun for morning, a sun on pale
 * sky for afternoon, a violet sunset for evening, an indigo moon for night.
 * Always shown next to the time's name, so colour is never the only clue.
 */
export function TimeTile({ timing, size = "md" }: { timing: keyof typeof TIMING_ICON; size?: "sm" | "md" | "lg" }) {
  const px = size === "sm" ? 18 : size === "lg" ? 26 : 22;
  return (
    <span className={`${styles.timed} ${size === "sm" ? styles.timeTileSm : size === "lg" ? styles.timeTileLg : styles.timeTile}`} data-time={timing} aria-hidden="true">
      <Icon name={TIMING_ICON[timing]} size={px} />
    </span>
  );
}
