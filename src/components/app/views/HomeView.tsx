import { ViewTransition } from "react";
import { t } from "@/i18n";
import { PersonSwitch, firstName } from "@/components/people/PersonSwitch";
import { formatDay, formatTime, medicineLabel } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { personAge, type Person } from "@/lib/people";
import { startOfDay } from "@/lib/plan";
import { activeMedicines, nextDose, type Dose } from "@/lib/schedule";
import type { DoseTaken, MealTimes, Visit } from "@/lib/types";
import styles from "../app.module.css";
import { both, Icon, TakenUndoBar, TIMING_ICON, type TakenUndo } from "../ui";

/** The night scene behind the next medicine (from the design review). Decorative. */
function HeroScene({ day }: { day: boolean }) {
  return (
    <svg className={styles.heroScene} viewBox="0 0 200 190" aria-hidden="true">
      <circle cx="151" cy="53" r="43" fill="#97e6d8" opacity=".075" />
      <circle cx="151" cy="53" r="33" fill="#97e6d8" opacity=".09" />
      {day ? <circle cx="151" cy="53" r="21" fill="#fff2be" /> : <path d="M155 29A25 25 0 1 0 175 62A26 26 0 0 1 155 29Z" fill="#fff2be" />}
      <path
        fill="#bcf6dc"
        d="m98 46 2 6 6 2-6 2-2 6-2-6-6-2 6-2zm76-26 1.5 4.5L180 26l-4.5 1.5L174 32l-1.5-4.5L168 26l4.5-1.5zM127 86l1.5 4.5L133 92l-4.5 1.5L127 98l-1.5-4.5L121 92l4.5-1.5z"
      />
      <g fill="#c5ffed">
        <circle cx="80" cy="24" r="1.4" />
        <circle cx="114" cy="32" r="1" />
        <circle cx="184" cy="85" r="1.3" />
        <circle cx="106" cy="87" r="1.6" />
      </g>
      <path d="M0 190Q133 125 200 95V190" fill="#4ab1a3" opacity=".47" />
      <path d="M0 130Q60 100 200 170V190H0" fill="#117271" />
      <path d="M8 190Q130 155 200 132V190" fill="#1a8780" />
      <g fill="#084e54">
        <path d="M145 190q13-27 55-32v32" />
        <path d="M170 186q-25-47 17-76-8 43-17 76m0-4q-29-11-30-42 26 13 30 42m10-5q-2-36 20-43-3 22-20 43" />
      </g>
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
  onDoctorCard,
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
  onDoctorCard: () => void;
  onSettings: () => void;
  /** The active person's health history: how many topics are answered. */
  history: { done: number; total: number } | null;
  onHistory: () => void;
}) {
  const theirs = active ? visits.filter((v) => v.personId === active.id) : [];
  const next = nextDose(theirs, taken, now, meals);
  const name = active ? firstName(active.name) : "";
  // Unclear names still to compare with the paper: kept in sight on Home, not only on Medicines.
  const toCheck = activeMedicines(theirs, startOfDay(now)).filter(
    ({ medicine }) => medicine.nameStatus === "unclear" && !medicine.checkedAt,
  );
  const age = active ? personAge(active, now) : null;

  return (
    <div className={styles.body}>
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
            <section key={next.dose.key} className={styles.hero} aria-label={t(lang, "nextDose")}>
              <HeroScene day={next.dose.timing === "morning" || next.dose.timing === "afternoon"} />
              <p className={styles.heroEyebrow} lang={htmlLang(lang)}>
                <Icon name={TIMING_ICON[next.dose.timing]} size={17} />
                {next.tomorrow ? `${t(lang, "tomorrow")} · ` : ""}
                {t(lang, "nextDose")}
              </p>
              <h2 className={styles.heroName} lang="en">
                {medicineLabel(next.dose.medicine)}
              </h2>
              <p className={styles.heroTime} lang={htmlLang(lang)}>
                {formatTime(next.dose.at, lang)}
                {lang === "en-IN" && ` · ${t(lang, `timing.${next.dose.timing}`)}`}
              </p>
              <div className={styles.heroActions}>
                {!next.tomorrow && (
                  <button
                    type="button"
                    className={styles.heroTake}
                    onClick={() => onTaken(next.dose)}
                    aria-label={`${both(lang, "markTaken")}: ${next.dose.medicine.name}`}
                  >
                    <Icon name="check" size={20} />
                    {t(lang, "markTaken")}
                  </button>
                )}
                <button
                  type="button"
                  className={styles.heroListen}
                  onClick={() => onHear(next.dose)}
                  aria-label={`${both(lang, "hearIt")}: ${next.dose.medicine.name}`}
                >
                  <Icon name="speaker" size={21} />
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
        {active && (
          <button type="button" className={styles.actionRow} onClick={onDoctorCard}>
            <span className={styles.actionGlyphBlue} aria-hidden="true">
              <Icon name="card" size={23} />
            </span>
            <span className={styles.actionText}>
              <span className={styles.actionTitle}>{t(lang, "showDoctorCard")}</span>
              <span className={styles.actionSub} lang="en">
                {active.name}
                {age !== null && ` · ${age} ${t("en-IN", "yearsUnit")}`}
              </span>
            </span>
            <Icon name="chevron" size={19} />
          </button>
        )}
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
