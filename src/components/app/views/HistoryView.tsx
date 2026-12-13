import { t } from "@/i18n";
import { formatDate } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { isDoctorSaid } from "@/lib/plan";
import type { Visit } from "@/lib/types";
import styles from "../app.module.css";
import { Icon, SourceDot } from "../ui";

export function HistoryView({
  lang,
  visits,
  onOpen,
  testReports = 0,
  onTests,
}: {
  lang: LanguageCode;
  /** This person's visits only, newest first. */
  visits: Visit[];
  onOpen: (id: string) => void;
  /** Checked papers with test results; with any, a row opens their tests over time. */
  testReports?: number;
  onTests?: () => void;
}) {
  return (
    <div className={styles.body}>
      {testReports > 0 && onTests && (
        <button type="button" className={styles.historyRow} onClick={onTests}>
          <span className={styles.historyText}>
            <span className={styles.historyName}>{t(lang, "lab.row")}</span>
            <span className={styles.historySub}>{testReports === 1 ? t(lang, "lab.rowNoteOne") : t(lang, "lab.rowNote", { n: testReports })}</span>
          </span>
          <Icon name="chevron" size={20} />
        </button>
      )}

      {visits.length === 0 ? (
        <div className={styles.empty}>
          <span className={styles.emptyIcon} aria-hidden="true">
            <Icon name="visits" size={32} />
          </span>
          <p>{t(lang, "noVisits")}</p>
        </div>
      ) : (
        <ul className={styles.group}>
          {visits.map((v) => (
            <li key={v.id}>
              <button type="button" className={styles.listItem} onClick={() => onOpen(v.id)}>
                <span className={styles.listText}>
                  <span className={styles.listMeta}>
                    <SourceDot doctor={isDoctorSaid(v.plan.speaker)} />
                    {formatDate(v.createdAt, lang)}
                  </span>
                  <span className={styles.listTitle} lang={htmlLang(lang)}>
                    {(lang === "en-IN" ? v.plan.problem : (v.plan.problemLocal ?? v.plan.problem)) ?? `${t(lang, "problem")}: ${t(lang, "notSaid")}`}
                  </span>
                  <span className={styles.listSub} lang="en">
                    {v.plan.medicines.map((m) => m.name).join(", ")}
                  </span>
                </span>
                <Icon name="chevron" className={styles.chev} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
