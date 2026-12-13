import { t } from "@/i18n";
import { formatTime, medicineLabel } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { TIMINGS } from "@/lib/plan";
import { dosesForDay, isMissed, nextDose, type Dose } from "@/lib/schedule";
import type { DoseTaken, MealTimes, Visit } from "@/lib/types";
import styles from "../app.module.css";
import { both, CheckTag, Icon, TakenUndoBar, TimeTile, type TakenUndo } from "../ui";

/** What to take now and the rest of today, for the person whose card is open. */
export function TodayView({
  lang,
  visits,
  taken,
  meals,
  now,
  onHear,
  onTaken,
  undoTaken,
  isJustTaken,
  onCheck,
}: {
  /** The person's own language: they are the one taking the medicine. */
  lang: LanguageCode;
  visits: Visit[];
  taken: DoseTaken[];
  meals: MealTimes;
  now: number;
  onHear: (dose: Dose) => void;
  onTaken: (dose: Dose) => void;
  /** The dose just marked taken, with a short Undo. */
  undoTaken: TakenUndo;
  /** True for a dose marked taken a moment ago; only that tick is drawn. */
  isJustTaken: (key: string) => boolean;
  /** Opens the check sheet for an unclear medicine name. */
  onCheck: (visitId: string, medicineId: string) => void;
}) {
  const next = nextDose(visits, taken, now, meals);
  const doneKeys = new Set(taken.map((d) => d.key));
  const today = dosesForDay(visits, now, meals);
  const allDone = today.length > 0 && today.every((d) => doneKeys.has(d.key));
  // The dose due now is shown in its place in the day, not repeated above the list.
  const nowKey = next && !next.tomorrow ? next.dose.key : null;
  // Today's doses in the order of the day, one group per part of the day.
  const slots = TIMINGS.map((timing) => ({ timing, doses: today.filter((d) => d.timing === timing) })).filter((s) => s.doses.length > 0);

  return (
    <div className={styles.body} lang={htmlLang(lang)}>

      {today.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <Icon name="pill" size={32} />
          </span>
          <p>{t(lang, "noMedicines")}</p>
        </div>
      ) : (
        <section className={styles.section} aria-label={t(lang, "todayMedicines")}>
          <TakenUndoBar lang={lang} undo={undoTaken} />
          {allDone && (
            <p className={styles.allDone}>
              <Icon name="check" size={20} />
              {t(lang, "allDoneToday")}
            </p>
          )}
          <div className={styles.slots}>
            {slots.map(({ timing, doses }) => {
              const slotDone = doses.filter((d) => doneKeys.has(d.key)).length;
              return (
                <section key={timing} className={styles.timed} data-time={timing} aria-labelledby={`slot-${timing}`}>
                  <h3 id={`slot-${timing}`} className={styles.slotHead}>
                    <TimeTile timing={timing} size="sm" />
                    <span className={styles.slotName}>{t(lang, `timing.${timing}`)}</span>
                    {slotDone === doses.length ? (
                      <span className={styles.slotDone}>
                        <Icon name="check" size={16} />
                        {t(lang, "taken")}
                      </span>
                    ) : (
                      <span className={styles.slotCount} aria-label={`${slotDone} / ${doses.length}`}>
                        {slotDone}/{doses.length}
                      </span>
                    )}
                  </h3>
                  <ul className={styles.slotList}>
                    {doses.map((d) => {
                      const done = doneKeys.has(d.key);
                      const isNow = d.key === nowKey;
                      const missed = isMissed(d, now, doneKeys);
                      return (
                        <li
                          key={d.key}
                          className={done ? styles.doseRowTaken : isNow ? styles.doseRowNow : missed ? styles.doseRowMissed : styles.doseRow}
                        >
                          <span className={styles.doseRowText}>
                            <span className={styles.doseRowName} lang="en">
                              {medicineLabel(d.medicine)}
                            </span>
                            {d.medicine.nameStatus === "unclear" && (
                              <span className={styles.rowFlag}>
                                <CheckTag
                                  lang={lang}
                                  checked={!!d.medicine.checkedAt}
                                  onCheck={() => onCheck(d.visitId, d.medicine.id)}
                                />
                              </span>
                            )}
                            <span className={styles.doseRowMeta}>
                              {isNow && <span className={styles.doseRowNext}>{t(lang, "nextDose")} · </span>}
                              {missed && <span className={styles.doseRowLate}>{t(lang, "missed")} · </span>}
                              {formatTime(d.at, lang)}
                              {d.medicine.food && <> · {t(lang, `food.${d.medicine.food}`)}</>}
                            </span>
                          </span>
                          {isNow && (
                            <button type="button" className={styles.iconBtn} onClick={() => onHear(d)} aria-label={`${both(lang, "hearIt")}: ${d.medicine.name}`}>
                              <Icon name="speaker" />
                            </button>
                          )}
                          {done ? (
                            <span className={isJustTaken(d.key) ? styles.doneMark : styles.doneMarkStill} role="img" aria-label={both(lang, "taken")}>
                              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                                <path d="M5 12.5l4.5 4.5L19 7.5" />
                              </svg>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={isNow ? styles.takeBtnNow : styles.takeBtn}
                              onClick={() => onTaken(d)}
                              aria-label={`${both(lang, "taken")}: ${d.medicine.name}`}
                            >
                              {t(lang, "taken")}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
