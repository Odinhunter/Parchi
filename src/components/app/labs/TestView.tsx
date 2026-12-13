"use client";

import { t, type StringKey } from "@/i18n";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { dayStart, savedMedicines } from "@/lib/labs/medicines";
import type { Reading } from "@/lib/labs/trends";
import { medicineLabel } from "@/lib/format";
import type { Visit } from "@/lib/types";
import type { Paper } from "@/lib/papers/schema";
import type { Person } from "@/lib/people";
import appStyles from "../app.module.css";
import { CheckTag, Icon } from "../ui";
import { shortDay } from "../papers/labels";
import { directionText, LevelTag, valueWithUnit } from "./TestsView";
import { TrendChart } from "./TrendChart";
import { useTrends } from "./useTrends";
import styles from "./labs.module.css";

/**
 * One test over time: every result, newest first, each opening the paper it
 * came from, then the other tests in the same group. The results list is the
 * main way in (screen readers, large text); the chart only repeats it.
 */
export function TestView({
  lang,
  person,
  papers,
  visits,
  testKey,
  onOpenTest,
  onOpenPaper,
}: {
  lang: LanguageCode;
  person: Person;
  papers: Paper[];
  visits: readonly Visit[];
  testKey: string;
  onOpenTest: (key: string) => void;
  onOpenPaper: (paperId: string) => void;
}) {
  const trends = useTrends(papers, person.id);
  const series = trends?.series.find((s) => s.key === testKey) ?? null;
  // From the first result on: what was saved in Parchi over the same time.
  const firstDate = series?.readings[0]?.date ?? null;
  const medicines = firstDate ? savedMedicines(visits, person.id, dayStart(firstDate)) : [];

  if (!trends || !series) {
    return (
      <div className={appStyles.body} lang={htmlLang(lang)}>
        <p className={styles.note} role="status">
          {t(lang, trends ? "lab.empty" : "lab.loading")}
        </p>
      </div>
    );
  }

  const direction = directionText(series, lang);
  const related = series.group === "unmatched" ? [] : trends.series.filter((s) => s.group === series.group && s.key !== series.key);
  const newestFirst = [...series.readings].reverse();

  const notes = (r: Reading) =>
    [
      series.mixedNames ? t(lang, "lab.printedAs", { name: r.printedName }) : null,
      series.mixedLabs && r.facility ? r.facility : null,
      r.notDrawn ? t(lang, `lab.notDrawn.${r.notDrawn}` as StringKey) : null,
    ].filter((x): x is string => !!x);

  return (
    <div className={appStyles.body} lang={htmlLang(lang)}>
      <div className={styles.head}>
        <h2 className={styles.name} lang="en">
          {series.label}
          {series.unit ? <span className={styles.resultUnit}> ({series.unit})</span> : null}
        </h2>
        {direction && <p className={styles.direction}>{direction}</p>}
      </div>

      <TrendChart series={series} lang={lang} onOpenPaper={onOpenPaper} />

      {series.sharedRange && <p className={styles.range}>{t(lang, "lab.range", { range: series.sharedRange })}</p>}

      <section className={appStyles.section} aria-labelledby="lab-results">
        <h2 id="lab-results" className={styles.groupTitle}>
          {t(lang, "lab.results")}
        </h2>
        <ul className={appStyles.group}>
          {newestFirst.map((r, i) => {
            const lines = notes(r);
            return (
              <li key={`${r.paperId}-${i}`}>
                <button type="button" className={styles.result} onClick={() => onOpenPaper(r.paperId)} aria-label={`${shortDay(r.date, lang)}: ${valueWithUnit(r)}. ${t(lang, "lab.openPaper")}`}>
                  <span className={styles.resultText}>
                    <span className={styles.resultDate}>{shortDay(r.date, lang)}</span>
                    <span className={r.notDrawn ? `${styles.resultValue} ${styles.muted}` : styles.resultValue}>
                      <span lang="en">{r.valueText}</span>
                      {r.unit && (
                        <span className={styles.resultUnit} lang="en">
                          {r.unit}
                        </span>
                      )}
                      <LevelTag level={r.level} lang={lang} />
                    </span>
                    {lines.map((line) => (
                      <span key={line} className={styles.resultNote}>
                        {line}
                      </span>
                    ))}
                  </span>
                  <Icon name="chevron" className={appStyles.chev} />
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {firstDate && series.readings.length >= 2 && (
        <section className={appStyles.section} aria-labelledby="lab-medicines">
          <h2 id="lab-medicines" className={styles.groupTitle}>
            {t(lang, "lab.medicines", { date: shortDay(firstDate, lang) })}
          </h2>
          {medicines.length === 0 ? (
            <p className={styles.small}>{t(lang, "lab.medicinesNone", { date: shortDay(firstDate, lang) })}</p>
          ) : (
            <ul className={styles.meds}>
              {medicines.map((m) => {
                const day = (ms: number) => shortDay(new Date(ms).toLocaleDateString("en-CA"), lang);
                const parts = [day(m.at), t(lang, m.byDoctor ? "lab.byDoctor" : "lab.bySaid")];
                if (m.days !== null) parts.push(t(lang, "lab.forDays", { n: m.days }));
                if (m.againAt.length > 0) parts.push(t(lang, "lab.again", { dates: m.againAt.map(day).join(", ") }));
                return (
                  <li key={m.key} className={styles.med}>
                    <span className={styles.medName}>
                      <span lang="en">{medicineLabel(m)}</span>
                      {m.toCheck && <CheckTag lang={lang} />}
                    </span>
                    <span className={styles.meta}>{parts.join(" · ")}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className={styles.small}>{t(lang, "lab.medicinesNote")}</p>
        </section>
      )}

      {related.length > 0 && (
        <section className={appStyles.section} aria-labelledby="lab-related">
          <h2 id="lab-related" className={styles.groupTitle}>
            {t(lang, "lab.related")}
          </h2>
          <ul className={appStyles.group}>
            {related.map((s) => {
              const latest = s.readings[s.readings.length - 1];
              return (
                <li key={s.key}>
                  <button type="button" className={appStyles.listItem} onClick={() => onOpenTest(s.key)}>
                    <span className={appStyles.listText}>
                      <span className={appStyles.listTitle} lang="en">
                        {s.label}
                      </span>
                      <span className={styles.rowValue}>
                        <strong lang="en">{valueWithUnit(latest)}</strong>
                        <LevelTag level={latest.level} lang={lang} />
                        <span className={styles.meta}>{shortDay(latest.date, lang)}</span>
                      </span>
                    </span>
                    <Icon name="chevron" className={appStyles.chev} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className={styles.small}>{t(lang, "lab.machine")}</p>
    </div>
  );
}
