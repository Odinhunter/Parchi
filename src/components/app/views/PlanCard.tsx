"use client";

import { useEffect, useRef, ViewTransition } from "react";
import { t } from "@/i18n";
import { shownStrength } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import type { Candidate } from "@/lib/medicine-match";
import { daysLeft, sortTimings, type Medicine, type Plan } from "@/lib/plan";
import styles from "../app.module.css";
import { both, CheckTag, Icon, L, TIMING_ICON } from "../ui";

type Course = { startedAt: number; now: number };

/** Days used out of the course, drawn to its real length. */
function CourseBar({ total, left, lang }: { total: number; left: number; lang: LanguageCode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.style.setProperty("--done", String(total === 0 ? 1 : (total - left) / total));
  });
  // A bar with nothing on it reads as broken: show it once the course has begun.
  const started = left < total;
  return (
    <div className={styles.course}>
      {started && (
        <div ref={ref} className={styles.courseTrack} aria-hidden="true">
          <span className={styles.courseFill} />
        </div>
      )}
      <span className={styles.courseText}>{left === 0 ? t(lang, "courseDone") : t(lang, "daysLeft", { n: left })}</span>
    </div>
  );
}

/** On the confirm screen the family can remove a medicine or pick the right product. */
type Edit = { onRemove?: (id: string) => void; onPick?: (id: string, c: Candidate) => void };
/** On a saved visit, tapping "Please check" opens the check sheet for that medicine. */
type Check = { onCheck?: (id: string) => void };

function MedicineRow({ m, lang, course, onRemove, onPick, onCheck }: { m: Medicine; lang: LanguageCode; course?: Course } & Edit & Check) {
  const timings = sortTimings(m.timing);
  const left = course ? daysLeft(m, course.startedAt, course.now) : null;
  const candidates = m.candidates ?? [];
  const strength = shownStrength(m.name, m.strength);
  // Everything uncertain about this medicine, said once, in one amber block.
  const doubt = !!m.heardAs || candidates.length > 0 || !!m.similarTo;
  return (
    <li className={onRemove ? `${styles.med} ${styles.medEditable}` : styles.med}>
      <span className={styles.medIcon} aria-hidden="true">
        <Icon name="pill" size={20} />
      </span>
      <div className={styles.medBody}>
        <p className={styles.medTitle}>
          {/* Medicine names are shown exactly as written, never translated. */}
          <span className={styles.medName} lang="en">
            {m.name}
          </span>
          {strength && (
            <span className={styles.medStrength} lang="en">
              {strength}
            </span>
          )}
          {m.nameStatus === "unclear" && !m.checkedAt && (
            <CheckTag lang={lang} onCheck={onCheck ? () => onCheck(m.id) : undefined} />
          )}
        </p>
        {doubt && (
          <div className={styles.doubt} lang={htmlLang(lang)}>
            {m.heardAs && <p>{t(lang, "heardAs", { name: m.heardAs })}</p>}
            {candidates.length > 0 &&
              (onPick ? (
                <>
                  <p className={styles.doubtAsk}>{t(lang, "whichOne")}</p>
                  <div className={styles.pickRow}>
                    {candidates.map((c) => (
                      <button key={c.name} type="button" className={styles.pickBtn} onClick={() => onPick(m.id, c)}>
                        <span lang="en">{c.name}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p>{t(lang, "couldBe", { names: candidates.map((c) => c.name).join(", ") })}</p>
              ))}
            {m.similarTo && (
              <p className={styles.doubtWarn}>
                <Icon name="alert" size={16} />
                {t(lang, "similarTo", { name: m.similarTo })}
              </p>
            )}
          </div>
        )}
        <div className={styles.chips} lang={htmlLang(lang)}>
          {!m.strength && <span className={styles.chipMissing}>{t(lang, "strengthNotSaid")}</span>}
          {/* All the times in one chip, so a twice-a-day medicine takes one line, not two. */}
          {timings.length > 0 ? (
            <span className={`${styles.chip} ${styles.timesChip}`}>
              {timings.map((x) => (
                <span key={x} className={`${styles.timePart} ${styles.timed}`} data-time={x}>
                  <Icon name={TIMING_ICON[x]} size={16} />
                  {t(lang, `timing.${x}`)}
                </span>
              ))}
            </span>
          ) : (
            <span className={styles.chipMissing}>
              <Icon name="clock" size={16} />
              {t(lang, "notSaid")}
            </span>
          )}
          {m.dose && (
            <span className={styles.chip} lang="en">
              {m.dose}
            </span>
          )}
          {m.food && <span className={styles.chip}>{t(lang, `food.${m.food}`)}</span>}
          {m.days !== null ? (
            <span className={styles.chip}>{m.days === 1 ? t(lang, "dayOne") : t(lang, "days", { n: m.days })}</span>
          ) : (
            <span className={styles.chipMissing}>
              {t(lang, "days", { n: "?" })} · {t(lang, "notSaid")}
            </span>
          )}
        </div>
        {/* Days left only once the course has begun; on day one it would repeat the chip above. */}
        {m.days !== null && left !== null && left < m.days && <CourseBar total={m.days} left={left} lang={lang} />}
      </div>
      {/* Remove sits at the end of the name row: a 48px target that costs no extra line. */}
      {onRemove && (
        <button
          type="button"
          className={styles.medRemove}
          onClick={() => onRemove(m.id)}
          aria-label={both(lang, "removeMedicine", { name: m.name })}
        >
          <Icon name="close" size={20} />
        </button>
      )}
    </li>
  );
}

/** Problem, medicines and next step, as one grouped card. */
export function PlanCard({
  plan,
  lang,
  course,
  heading: H = "h2",
  onRemove,
  onPick,
  onCheck,
}: Edit & Check & {
  plan: Plan;
  lang: LanguageCode;
  course?: Course;
  /** h3 when the card is shown inside another page (the front page's preview). */
  heading?: "h2" | "h3";
}) {
  const problem = lang === "en-IN" ? plan.problem : (plan.problemLocal ?? plan.problem);
  const next = lang === "en-IN" ? plan.nextStep : (plan.nextStepLocal ?? plan.nextStep);
  return (
    <div className={styles.card}>
      <section className={styles.cardRow}>
        <H className={styles.rowTitle}>
          <L lang={lang} k="problem" />
        </H>
        <p className={styles.rowText} lang={htmlLang(lang)}>
          {problem ?? t(lang, "notSaid")}
        </p>
      </section>
      <section className={styles.cardRow}>
        <H className={styles.rowTitle}>
          <L lang={lang} k="medicines" />
        </H>
        {plan.medicines.length === 0 ? (
          <p className={styles.rowText}>{t(lang, "noMedicines")}</p>
        ) : (
          <ul className={styles.meds}>
            {plan.medicines.map((m) => (
              // Removing a medicine: its row fades out and the rows below close the gap; Undo fades it back in.
              <ViewTransition
                key={m.id}
                enter={{ edit: "row-in", default: "none" }}
                exit={{ edit: "row-out", default: "none" }}
                update={{ edit: "row-shift", default: "none" }}
                default="none"
              >
                <MedicineRow m={m} lang={lang} course={course} onRemove={onRemove} onPick={onPick} onCheck={onCheck} />
              </ViewTransition>
            ))}
          </ul>
        )}
      </section>
      <section className={styles.cardRow}>
        <H className={styles.rowTitle}>
          <L lang={lang} k="nextStep" />
        </H>
        <p className={styles.rowText} lang={htmlLang(lang)}>
          {next ?? t(lang, "notSaid")}
        </p>
      </section>
    </div>
  );
}
