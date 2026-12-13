"use client";

import { t, type StringKey } from "@/i18n";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { GROUPS } from "@/lib/labs/groups";
import type { Reading, TestSeries } from "@/lib/labs/trends";
import type { Paper } from "@/lib/papers/schema";
import type { Person } from "@/lib/people";
import { firstName } from "@/components/people/PersonSwitch";
import appStyles from "../app.module.css";
import { Icon } from "../ui";
import { shortDay } from "../papers/labels";
import { useTrends } from "./useTrends";
import styles from "./labs.module.css";

/** "7.8 %", as printed. English and Latin digits, like the paper. */
export function valueWithUnit(r: Pick<Reading, "valueText" | "unit">): string {
  return r.unit ? `${r.valueText} ${r.unit}` : r.valueText;
}

export function LevelTag({ level, lang }: { level: Reading["level"]; lang: LanguageCode }) {
  if (!level) return null;
  return <span className={styles.level}>{t(lang, level === "high" ? "pp.high" : "pp.low")}</span>;
}

export function directionText(s: TestSeries, lang: LanguageCode): string | null {
  if (!s.direction) return null;
  return t(lang, `lab.${s.direction}` as StringKey);
}

const count = (n: number, lang: LanguageCode) => (n === 1 ? t(lang, "lab.readingOne") : t(lang, "lab.readings", { n }));

/**
 * One person's tests, related tests together (sugar, kidney, cholesterol…),
 * each with its newest result. Nothing here judges a result: high/low is what
 * the paper's own printed range says, and "higher than last time" is only a
 * comparison of two numbers.
 */
export function TestsView({
  lang,
  person,
  papers,
  onOpenTest,
  onOpenPaper,
}: {
  lang: LanguageCode;
  person: Person;
  papers: Paper[];
  onOpenTest: (key: string) => void;
  onOpenPaper: (paperId: string) => void;
}) {
  const trends = useTrends(papers, person.id);
  const name = firstName(person.name);

  if (!trends) {
    return (
      <div className={appStyles.body} lang={htmlLang(lang)}>
        <p className={styles.note} role="status">
          {t(lang, "lab.loading")}
        </p>
      </div>
    );
  }

  const groups = GROUPS.map((g) => ({ group: g, series: trends.series.filter((s) => s.group === g) })).filter((g) => g.series.length > 0);

  return (
    <div className={appStyles.body} lang={htmlLang(lang)}>
      {trends.series.length === 0 && trends.loose.length === 0 ? (
        <p className={styles.note}>{t(lang, "lab.empty")}</p>
      ) : (
        <p className={styles.intro}>{t(lang, "lab.intro", { name })}</p>
      )}
      {trends.leftOut > 0 && (
        <p className={styles.small}>{trends.leftOut === 1 ? t(lang, "lab.leftOutOne") : t(lang, "lab.leftOut", { n: trends.leftOut })}</p>
      )}

      {groups.map(({ group, series }) => (
        <section key={group} className={appStyles.section} aria-labelledby={`lab-${group}`}>
          <h2 id={`lab-${group}`} className={styles.groupTitle}>
            {t(lang, `lab.group.${group}` as StringKey)}
          </h2>
          {group === "unmatched" && <p className={styles.small}>{t(lang, "lab.unmatchedNote")}</p>}
          <ul className={appStyles.group}>
            {series.map((s) => {
              const latest = s.readings[s.readings.length - 1];
              const direction = directionText(s, lang);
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
                      <span className={styles.meta}>{[direction, count(s.readings.length, lang)].filter(Boolean).join(" · ")}</span>
                    </span>
                    <Icon name="chevron" className={appStyles.chev} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {trends.loose.length > 0 && (
        <section className={appStyles.section} aria-labelledby="lab-loose">
          <h2 id="lab-loose" className={styles.groupTitle}>
            {t(lang, "lab.loose")}
          </h2>
          <p className={styles.small}>{t(lang, "lab.looseNote")}</p>
          <ul className={appStyles.group}>
            {trends.loose.map((r, i) => (
              <li key={`${r.paperId}-${i}`}>
                <button type="button" className={appStyles.listItem} onClick={() => onOpenPaper(r.paperId)}>
                  <span className={appStyles.listText}>
                    <span className={appStyles.listTitle} lang="en">
                      {r.printedName}
                    </span>
                    <span className={styles.rowValue}>
                      <strong lang="en">{valueWithUnit(r)}</strong>
                      <LevelTag level={r.level} lang={lang} />
                      <span className={styles.meta}>{shortDay(r.date, lang)}</span>
                    </span>
                  </span>
                  <Icon name="chevron" className={appStyles.chev} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(trends.series.length > 0 || trends.loose.length > 0) && <p className={styles.small}>{t(lang, "lab.machine")}</p>}
    </div>
  );
}
