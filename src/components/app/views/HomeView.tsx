import { ViewTransition } from "react";
import { t } from "@/i18n";
import { PersonSwitch, firstName } from "@/components/people/PersonSwitch";
import { formatDay, formatTime, medicineLabel } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import type { Person } from "@/lib/people";
import { startOfDay } from "@/lib/plan";
import { activeMedicines, nextDose, type Dose } from "@/lib/schedule";
import type { DoseTaken, MealTimes, Visit } from "@/lib/types";
import styles from "../app.module.css";
import { both, Icon, TakenUndoBar, TIMING_ICON, type TakenUndo } from "../ui";

/**
 * The scene behind the next medicine: a wide strip across the whole card, so
 * it reads at this height. Day: sun with turning rays, drifting clouds, green
 * hills. Night: moon, twinkling stars, dark hills. Decorative.
 */
function HeroScene({ day, roomy }: { day: boolean; roomy: boolean }) {
  // With a Taken button at the right, the sun or moon sits in the free space above the name instead.
  const sky = roomy ? undefined : "translate(-94 -6)";
  return (
    <svg className={styles.heroScene} viewBox="0 0 360 72" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      {day ? (
        <>
          <g transform={sky}>
          <circle cx="262" cy="12" r="30" fill="#fff6c9" opacity=".13" />
          <circle cx="262" cy="12" r="21" fill="#fff6c9" opacity=".2" />
          <g className={styles.sceneRays} stroke="#ffe48a" strokeWidth="2.6" strokeLinecap="round">
            <path d="M262-14v6M262 32v6M236 12h6M282 12h6M244-6l4 4M276 26l4 4M244 30l4-4M276-2l4-4" />
          </g>
          <circle cx="262" cy="12" r="13" fill="#ffd45e" />
          </g>
          <g className={styles.sceneCloud} fill="#ffffff" opacity=".8">
            <path d="M206 14q1-8 9-7 3-6 10-4 7 1 7 8 5 1 5 5h-33q-4 0-4-1t6-1Z" />
          </g>
          <g className={styles.sceneCloudSlow} fill="#ffffff" opacity=".55">
            <path d="M306 34q1-6 7-5 2-5 8-3 5 1 5 6 4 1 4 4h-26q-3 0-3-1t5-1Z" />
          </g>
          <path d="M150 72Q250 44 360 40V72Z" fill="#8fdcc0" opacity=".45" />
          <path d="M210 72Q300 50 360 58V72Z" fill="#3aa58a" />
          <path d="M268 72q22-14 46-14t46 4V72Z" fill="#52b897" />
          <path fill="#2a7f6b" d="M336 72q-12-24 10-40-4 22-10 40m0-2q-15-6-16-22 14 7 16 22m6-3q-1-19 11-23-2 12-11 23" />
        </>
      ) : (
        <>
          <g transform={sky}>
          <circle cx="262" cy="14" r="28" fill="#97e6d8" opacity=".08" />
          <circle cx="262" cy="14" r="20" fill="#97e6d8" opacity=".1" />
          <path d="M265 0A15 15 0 1 0 277 20A16 16 0 0 1 265 0Z" fill="#fff2be" />
          </g>
          <path className={styles.sceneTwinkle} fill="#bcf6dc" d="m214 10 1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6z" />
          <path className={styles.sceneTwinkleLate} fill="#bcf6dc" d="m316 8 1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3-3.3-1.2 3.3-1.2z" />
          <path className={styles.sceneTwinkleLate} fill="#bcf6dc" d="m300 44 1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3-3.3-1.2 3.3-1.2z" />
          <g fill="#c5ffed">
            <circle cx="232" cy="6" r="1.2" />
            <circle cx="236" cy="40" r="1" />
            <circle cx="340" cy="30" r="1.2" />
            <circle cx="350" cy="10" r="1" />
          </g>
          <path d="M150 72Q250 44 360 40V72Z" fill="#4ab1a3" opacity=".4" />
          <path d="M210 72Q300 50 360 58V72Z" fill="#117271" />
          <path d="M268 72q22-14 46-14t46 4V72Z" fill="#1a8780" />
          <path fill="#084e54" d="M336 72q-12-24 10-40-4 22-10 40m0-2q-15-6-16-22 14 7 16 22m6-3q-1-19 11-23-2 12-11 23" />
        </>
      )}
    </svg>
  );
}

/** The Parchi wordmark: sound bars in a teal tile. */
export function Brand() {
  return (
    <span className={styles.brand}>
      <span className={styles.brandMark} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22">
          <path d="M3 10v4m4.5-8v12M12 3v18m4.5-15v12M21 10v4" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      </span>
      Parchi
    </span>
  );
}

/**
 * Whose day it is, what to take next, anything to check, and the big Record
 * button. The phone holder picks a person, then hands the phone to the doctor.
 */
export function HomeView({
  lang,
  people,
  active,
  live,
  sampleMode,
  notice,
  visits,
  taken,
  meals,
  now,
  onPick,
  onAdd,
  onMic,
  micBusy,
  onSample,
  onTaken,
  undoTaken,
  onHear,
  onCheck,
  onSettings,
  history,
  onHistory,
}: {
  lang: LanguageCode;
  people: Person[];
  active: Person | null;
  live: boolean;
  /** Known to be without a key: shows the small sample-mode pill. */
  sampleMode: boolean;
  notice: string | null;
  visits: Visit[];
  taken: DoseTaken[];
  meals: MealTimes;
  now: number;
  onPick: (id: string) => void;
  onAdd: () => void;
  onMic: () => void;
  /** Record was tapped and the app is checking whether live speech is on. */
  micBusy: boolean;
  onSample: () => void;
  onTaken: (dose: Dose) => void;
  /** The dose just marked taken, with a short Undo. */
  undoTaken: TakenUndo;
  /** Read the next medicine's reminder aloud. */
  onHear: (dose: Dose) => void;
  /** Opens the check sheet for an unclear medicine name. */
  onCheck: (visitId: string, medicineId: string) => void;
  onSettings: () => void;
  /** The active person's health history: how many topics are answered. */
  history: { done: number; total: number } | null;
  onHistory: () => void;
}) {
  const theirs = active ? visits.filter((v) => v.personId === active.id) : [];
  const next = nextDose(theirs, taken, now, meals);
  const name = active ? firstName(active.name) : "";
  // Morning and afternoon doses get the day scene; evening and night the night one.
  const isDay = !!next && (next.dose.timing === "morning" || next.dose.timing === "afternoon");
  // Unclear names still to compare with the paper: kept in sight on Home, not only on Medicines.
  const toCheck = activeMedicines(theirs, startOfDay(now)).filter(
    ({ medicine }) => medicine.nameStatus === "unclear" && !medicine.checkedAt,
  );

  return (
    <div className={`${styles.body} ${styles.homeBody}`}>
      <div className={styles.homeTop}>
        <Brand />
        {sampleMode && (
          <span className={styles.samplePill} title={t(lang, "sampleBanner")}>
            {t(lang, "sampleShort")}
          </span>
        )}
        <button type="button" className={styles.iconBtn} onClick={onSettings} aria-label={both(lang, "settingsTitle")}>
          <Icon name="settings" />
        </button>
      </div>

      <PersonSwitch lang={lang} people={people} active={active} onPick={onPick} onAdd={onAdd} large label={t(lang, "whoIsThisFor")} />

      {active && (
        <div className={styles.dayHead}>
          <h1 className={styles.dayTitle}>{t(lang, "dayOf", { name })}</h1>
          <span className={styles.dayDate}>{formatDay(now, lang)}</span>
        </div>
      )}

      {notice && (
        <p className={styles.noticeError} role="alert">
          {notice}
        </p>
      )}

      {(next || toCheck.length > 0) && (
        <div className={styles.homeCare}>
          {next && (
            // Keyed so the next dose replaces this one rather than editing it.
            <section
              key={next.dose.key}
              className={isDay ? `${styles.hero} ${styles.heroDay}` : styles.hero}
              aria-label={t(lang, "nextDose")}
            >
              <HeroScene day={isDay} roomy={next.tomorrow} />
              {/* One row: when, then what, at the left; the actions at the right. */}
              <div className={styles.heroText}>
                <p className={styles.heroEyebrow} lang={htmlLang(lang)}>
                  <Icon name={TIMING_ICON[next.dose.timing]} size={16} />
                  {/* Today: just the time (the card is the next medicine, as its label says). */}
                  {next.tomorrow && `${t(lang, "tomorrow")} · `}
                  {formatTime(next.dose.at, lang)}
                </p>
                <h2 className={styles.heroName} lang="en">
                  {medicineLabel(next.dose.medicine)}
                </h2>
              </div>
              <div className={styles.heroActions}>
                {!next.tomorrow && (
                  <button
                    type="button"
                    className={styles.heroTake}
                    onClick={() => onTaken(next.dose)}
                    aria-label={`${both(lang, "markTaken")}: ${next.dose.medicine.name}`}
                  >
                    <Icon name="check" size={18} />
                    {t(lang, "taken")}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.heroListen}
                  onClick={() => onHear(next.dose)}
                  aria-label={`${both(lang, "hearIt")}: ${next.dose.medicine.name}`}
                >
                  <Icon name="speaker" size={20} />
                </button>
              </div>
            </section>
          )}
          {toCheck.length > 0 && (
            <button
              type="button"
              className={styles.warnRow}
              onClick={() => onCheck(toCheck[0].visit.id, toCheck[0].medicine.id)}
              aria-haspopup="dialog"
            >
              <Icon name="alert" size={21} />
              <span className={styles.warnRowText}>
                {toCheck.length === 1 ? t(lang, "checkNameOne") : t(lang, "checkNames", { n: toCheck.length })}
              </span>
              <Icon name="chevron" size={19} />
            </button>
          )}
        </div>
      )}

      <TakenUndoBar lang={lang} undo={undoTaken} />

      <div className={styles.micArea}>
        <span className={styles.micWrap}>
          <span className={styles.micHalo} aria-hidden="true" />
          {/* Shares its name with the listening circle: the orb flies there on Record. */}
          <ViewTransition name="speak-orb" share={{ fade: "orb-morph", default: "none" }} default="none">
            <button
              type="button"
              className={micBusy ? `${styles.mic} ${styles.micBusy}` : styles.mic}
              onClick={onMic}
              disabled={micBusy}
              aria-busy={micBusy}
              aria-describedby="mic-help"
            >
              <Icon name="mic" size={48} />
              <span className={styles.micLabel} lang={htmlLang(lang)}>{t(lang, "recordVisit")}</span>
            </button>
          </ViewTransition>
        </span>
        {/* Whose visit this records, so a switch of person is never missed. */}
        <p id="mic-help" className={styles.micHelp}>
          {/* English uses the design review's line. Other languages keep the reviewed
              "For {name}" + "Hand the phone to the doctor": a machine translation of
              "Doctor speaks for" came out as "on behalf of". */}
          {!active
            ? t(lang, "handToDoctor")
            : lang === "en-IN"
              ? t(lang, "doctorSpeaksFor", { name })
              : `${t(lang, "forPerson", { name })} · ${t(lang, "handToDoctor")}`}
        </p>
        {live && (
          <button type="button" className={styles.linkBtn} onClick={onSample} aria-label={both(lang, "trySample")}>
            {t(lang, "trySample")}
          </button>
        )}
      </div>

      <div className={styles.homeActions}>
        {/* The health history, until it is complete. */}
        {active && history && history.done < history.total && (
          <button type="button" className={styles.actionRow} onClick={onHistory}>
            <span className={styles.actionGlyphPurple} aria-hidden="true">
              <Icon name="visits" size={23} />
            </span>
            <span className={styles.actionText}>
              <span className={styles.actionTitle}>{t(lang, "onb.hxTitle", { name })}</span>
              <span className={styles.actionSub}>
                {history.done > 0 ? t(lang, "hx.progress", { done: history.done, total: history.total }) : t(lang, "onb.hxNote")}
              </span>
            </span>
            <Icon name="chevron" size={19} />
          </button>
        )}
      </div>
    </div>
  );
}
