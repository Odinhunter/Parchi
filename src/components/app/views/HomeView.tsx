import { ViewTransition } from "react";
import { t } from "@/i18n";
import { PersonSwitch, firstName } from "@/components/people/PersonSwitch";
import { formatTime, medicineLabel } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import type { Person } from "@/lib/people";
import { nextDose, type Dose } from "@/lib/schedule";
import type { DoseTaken, MealTimes, Visit } from "@/lib/types";
import styles from "../app.module.css";
import { both, CheckTag, Icon, TakenUndoBar, TimeTile, type TakenUndo } from "../ui";

/**
 * Who the visit is for, what to take next, and the big Speak button. The
 * phone holder picks a person, then hands the phone to the doctor.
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
  onToday,
  onTaken,
  undoTaken,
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
  /** Speak was tapped and the app is checking whether live speech is on. */
  micBusy: boolean;
  onSample: () => void;
  onToday: () => void;
  onTaken: (dose: Dose) => void;
  /** The dose just marked taken, with a short Undo. */
  undoTaken: TakenUndo;
  onSettings: () => void;
  /** The active person's health history: how many topics are answered. */
  history: { done: number; total: number } | null;
  onHistory: () => void;
}) {
  const owner = people.find((p) => p.relation === "self") ?? people[0];
  const theirs = active ? visits.filter((v) => v.personId === active.id) : [];
  const next = nextDose(theirs, taken, now, meals);

  return (
    <div className={styles.body}>
      <div className={styles.homeTop}>
        <h1 className={styles.greeting}>{t(lang, "greeting", { name: owner ? firstName(owner.name) : "" })}</h1>
        {sampleMode && (
          <span className={styles.samplePill} title={t(lang, "sampleBanner")}>
            {t(lang, "sampleShort")}
          </span>
        )}
        <button type="button" className={styles.iconBtn} onClick={onSettings} aria-label={both(lang, "settingsTitle")}>
          <Icon name="settings" />
        </button>
      </div>

      <section className={`${styles.section} ${styles.whoFor}`} aria-labelledby="who-for">
        <h2 id="who-for" className={styles.sectionLabel}>
          {t(lang, "whoIsThisFor")}
        </h2>
        <PersonSwitch
          lang={lang}
          people={people}
          active={active}
          onPick={onPick}
          onAdd={onAdd}
          large
          label={t(lang, "whoIsThisFor")}
        />
      </section>

      {notice && (
        <p className={styles.noticeError} role="alert">
          {notice}
        </p>
      )}

      {next && (
        // One slim row: when, what, and Taken. Food, "Please check" and the full plan are on Medicines (tap the row).
        // Keyed so the next dose replaces this one rather than editing it.
        <section key={next.dose.key} className={styles.nextCard} aria-label={t(lang, "nextDose")}>
          <button type="button" className={styles.nextOpen} onClick={onToday}>
            <TimeTile timing={next.dose.timing} />
            <span className={styles.nextText}>
              <span className={styles.nextName} lang="en">
                {medicineLabel(next.dose.medicine)}
              </span>
              <span className={styles.nextLabel} lang={htmlLang(lang)}>
                {next.tomorrow ? `${t(lang, "tomorrow")} · ` : ""}
                {formatTime(next.dose.at, lang)}
              </span>
              {/* An unclear name keeps its flag here too, not only on Medicines. */}
              {next.dose.medicine.nameStatus === "unclear" && (
                <span className={styles.nextFlag}>
                  <CheckTag lang={lang} checked={!!next.dose.medicine.checkedAt} />
                </span>
              )}
            </span>
          </button>
          {next.tomorrow ? (
            <span className={styles.nextChevron} aria-hidden="true">
              <Icon name="chevron" size={20} />
            </span>
          ) : (
            <button type="button" className={styles.takeBtn} onClick={() => onTaken(next.dose)}>
              {t(lang, "taken")}
            </button>
          )}
        </section>
      )}

      <TakenUndoBar lang={lang} undo={undoTaken} />

      <div className={styles.micArea}>
        <span className={styles.micWrap}>
          <span className={styles.micHalo} aria-hidden="true" />
          {/* Shares its name with the listening circle: the orb flies there on Speak. */}
          <ViewTransition name="speak-orb" share={{ fade: "orb-morph", default: "none" }} default="none">
            <button
              type="button"
              className={micBusy ? `${styles.mic} ${styles.micBusy}` : styles.mic}
              onClick={onMic}
              disabled={micBusy}
              aria-busy={micBusy}
              aria-describedby="mic-help"
            >
              <Icon name="mic" size={56} />
              <span className={styles.micLabel}>{t(lang, "speak")}</span>
            </button>
          </ViewTransition>
        </span>
        <p id="mic-help" className={styles.micHelp}>
          {/* Whose visit this records, so a switch of person is never missed. */}
          {active && <strong className={styles.micFor}>{t(lang, "forPerson", { name: firstName(active.name) })}</strong>}
          {t(lang, "handToDoctor")}
        </p>
        {live && (
          <button type="button" className={styles.linkBtn} onClick={onSample} aria-label={both(lang, "trySample")}>
            {t(lang, "trySample")}
          </button>
        )}
      </div>

      {/* One slim row, never in the way of Speak: the health history, until it is complete. */}
      {active && history && history.done < history.total && (
        <button type="button" className={styles.historyRow} onClick={onHistory}>
          <span className={styles.nextText}>
            <span className={styles.historyName}>{t(lang, "onb.hxTitle", { name: firstName(active.name) })}</span>
            <span className={styles.nextLabel}>
              {history.done > 0 ? t(lang, "hx.progress", { done: history.done, total: history.total }) : t(lang, "onb.hxNote")}
            </span>
          </span>
          <Icon name="chevron" size={20} />
        </button>
      )}
    </div>
  );
}
