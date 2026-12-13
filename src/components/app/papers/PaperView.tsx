"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { t, type StringKey } from "@/i18n";
import type { Background, BackgroundItem } from "@/lib/background/schema";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { isEmptyReading, medicineLabel, nameCheck, paperReading, suggestionsFrom } from "@/lib/papers/check";
import { MAX_PAGES, PAPER_KINDS, type Paper, type PaperKind, type PaperTest } from "@/lib/papers/schema";
import type { Person } from "@/lib/people";
import appStyles from "../app.module.css";
import { firstName } from "@/components/people/PersonSwitch";
import { Icon } from "../ui";
import { PaperImage, usePageSrc } from "./PaperImage";
import type { AddProblem } from "./usePapers";
import styles from "./papers.module.css";

/** One test as the doctor reads it: "7.8 %  (4.0 - 5.6)  High". English, as printed. */
export function TestRow({ test, lang }: { test: PaperTest; lang: LanguageCode }) {
  const level = test.outside ?? test.flag;
  return (
    <li className={styles.test} lang="en">
      <span className={styles.testName}>{test.name}</span>
      <span className={styles.testValue}>
        <span className={test.unclear ? styles.unclear : undefined}>
          {test.value}
          {test.unit ? ` ${test.unit}` : ""}
        </span>
        {test.unclear && <span className={styles.unclearTag}> ({t(lang, "pp.unclearValue")})</span>}
        {level && <span className={styles.level}>{t(lang, level === "high" ? "pp.high" : "pp.low")}</span>}
        {test.inPdf && <span className={styles.inPdf}>{t(lang, "pp.inPdf")}</span>}
      </span>
      {test.range && <span className={styles.testRange}>{test.range}</span>}
    </li>
  );
}

/** Full screen photo: fit to the screen, or zoomed to its real size to read small print. */
function Viewer({ paper, start, lang, onClose }: { paper: Paper; start: number; lang: LanguageCode; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(false);
  const src = usePageSrc(paper, index);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className={styles.viewer} role="dialog" aria-modal="true" aria-label={t(lang, "pp.view")}>
      <div className={styles.viewerBar}>
        <button type="button" className={styles.viewerBtn} onClick={onClose} aria-label={t(lang, "pp.close")}>
          <Icon name="close" size={24} />
        </button>
        {paper.pages > 1 && <span className={styles.viewerCount}>{t(lang, "pp.pageOf", { n: index + 1, total: paper.pages })}</span>}
        <button type="button" className={styles.viewerBtn} onClick={() => setZoom((z) => !z)}>
          {t(lang, zoom ? "pp.fit" : "pp.zoom")}
        </button>
      </div>
      <div className={zoom ? `${styles.viewerScroll} ${styles.viewerZoom}` : styles.viewerScroll}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
        {src && <img className={styles.viewerImg} src={src} alt={t(lang, "pp.pageOf", { n: index + 1, total: paper.pages })} />}
      </div>
      {paper.pages > 1 && (
        <div className={styles.viewerPages}>
          <button type="button" className={styles.viewerBtn} disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
            ‹
          </button>
          <button type="button" className={styles.viewerBtn} disabled={index >= paper.pages - 1} onClick={() => setIndex((i) => i + 1)}>
            ›
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

/**
 * One paper: its photos, what was read from it, and the family's check:
 * whose paper, what kind, which date. Nothing reaches the doctor card until
 * they say it is right. Illnesses and medicines found on it are then offered
 * for the health history, one tap each.
 */
export function PaperView({
  lang,
  person,
  paper,
  live,
  bg,
  onAddPage,
  onRetry,
  onConfirm,
  onDelete,
  onAddToHistory,
  onTests = null,
}: {
  lang: LanguageCode;
  person: Person;
  paper: Paper;
  live: boolean;
  bg: Background | null;
  onAddPage: (file: File) => Promise<AddProblem | null>;
  onRetry: () => void;
  onConfirm: (kind: PaperKind, date: string | null) => void;
  onDelete: () => void;
  onAddToHistory: (item: BackgroundItem) => void;
  /** Opens this person's tests over time (when they have two or more checked reports). */
  onTests?: (() => void) | null;
}) {
  const reading = paperReading(paper);
  const [kindEdit, setKind] = useState<PaperKind | null>(null);
  const [dateEdit, setDate] = useState<string | null | undefined>(undefined);
  const [viewing, setViewing] = useState<number | null>(null);
  const [problem, setProblem] = useState<AddProblem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [now] = useState(() => Date.now());

  const kind = kindEdit ?? paper.kind ?? reading?.kind ?? "other";
  const date = dateEdit !== undefined ? dateEdit : (paper.date ?? reading?.date ?? null);
  const name = firstName(person.name);
  const check = nameCheck(reading?.patientName ?? null, person.name);
  const changed = paper.status === "confirmed" && (kind !== paper.kind || date !== paper.date);
  const suggestions = paper.status === "confirmed" ? suggestionsFrom(paper, bg, now, person.relation === "self" ? "self" : "family") : [];
  const empty = reading ? isEmptyReading(reading) : false;

  return (
    <div className={appStyles.body} lang={htmlLang(lang)}>
      <div className={styles.pages}>
        {Array.from({ length: paper.pages }, (_, i) => (
          <button key={i} type="button" className={styles.pageBtn} onClick={() => setViewing(i)} aria-label={`${t(lang, "pp.view")} · ${t(lang, "pp.pageOf", { n: i + 1, total: paper.pages })}`}>
            <PaperImage paper={paper} index={i} className={styles.pageImg} alt="" />
          </button>
        ))}
        {!paper.sample && !paper.pdfPages && paper.pages < MAX_PAGES && (
          <label className={styles.pageAdd}>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className={appStyles.hiddenInput}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                setProblem(await onAddPage(file));
              }}
            />
            <Icon name="plus" size={24} />
            <span>{t(lang, "pp.addPage")}</span>
          </label>
        )}
      </div>
      {problem && (
        <p className={styles.problem} role="alert">
          {t(lang, `pp.problem.${problem}` as StringKey)}
        </p>
      )}

      {/* Lab PDFs often end in pages of terms: the first pages are kept, and the family is told. */}
      {paper.pdfPages && paper.pdfPages > paper.pages ? <p className={styles.note}>{t(lang, "pp.pdfFirst", { n: paper.pages, total: paper.pdfPages })}</p> : null}

      {(paper.status === "waiting" || paper.status === "reading") && (
        <div className={styles.waitBox} role="status">
          <p className={styles.waitTitle}>{t(lang, paper.status === "reading" ? "pp.status.reading" : live ? "pp.status.waiting" : "pp.status.saved")}</p>
          <p className={styles.note}>{t(lang, live ? "pp.readingNote" : "pp.notLive")}</p>
        </div>
      )}

      {paper.status === "failed" && (
        <div className={styles.failBox} role="alert">
          <p className={styles.note}>{t(lang, paper.error === "budget_exhausted" || paper.error === "upstream_quota" ? "pp.error.paused" : "pp.error.generic")}</p>
          <button type="button" className={appStyles.secondaryBtn} onClick={onRetry}>
            {t(lang, "pp.retry")}
          </button>
        </div>
      )}

      {reading && (paper.status === "read" || paper.status === "confirmed") && (
        <>
          {empty && <p className={styles.note}>{t(lang, "pp.nothingFound")}</p>}

          {reading.patientName && (
            <div className={check === "mismatch" && !paper.nameConfirmed ? styles.nameWarn : styles.nameOk}>
              <p className={styles.nameLine}>{t(lang, "pp.nameOnPaper", { name: reading.patientName })}</p>
              {check === "mismatch" && !paper.nameConfirmed && <p className={styles.nameNote}>{t(lang, "pp.notThem")}</p>}
            </div>
          )}

          <fieldset className={styles.field}>
            <legend className={styles.label}>{t(lang, "pp.kindLabel")}</legend>
            <div className={styles.kinds}>
              {PAPER_KINDS.map((k) => (
                <button key={k} type="button" className={kind === k ? styles.kindOn : styles.kind} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {t(lang, `pp.kind.${k}` as StringKey)}
                </button>
              ))}
            </div>
          </fieldset>

          <label className={styles.field}>
            <span className={styles.label}>{t(lang, "pp.dateLabel")}</span>
            <input
              className={styles.dateInput}
              type="date"
              value={date ?? ""}
              max={new Date(now).toISOString().slice(0, 10)}
              min="1950-01-01"
              onChange={(e) => setDate(e.target.value || null)}
            />
            {!reading.date && <span className={styles.hint}>{reading.dateText ? `${t(lang, "pp.dateUnclear")} (${reading.dateText})` : t(lang, "pp.dateUnclear")}</span>}
          </label>

          {!empty && (
            <section className={styles.found} aria-labelledby="pp-found">
              <h2 id="pp-found" className={styles.foundTitle}>
                {t(lang, "pp.found")}
              </h2>
              {(reading.facility || reading.doctor) && (
                <p className={styles.where} lang="en">
                  {[reading.facility, reading.doctor].filter(Boolean).join(" · ")}
                </p>
              )}
              {reading.tests.length > 0 && <ul className={styles.tests}>{reading.tests.map((tst, i) => <TestRow key={i} test={tst} lang={lang} />)}</ul>}
              {reading.diagnoses.length > 0 && (
                <p className={styles.line} lang="en">
                  <span className={styles.lineLabel}>{t(lang, "pp.diagnoses")}:</span> {reading.diagnoses.join("; ")}
                </p>
              )}
              {reading.medicines.length > 0 && (
                <p className={styles.line} lang="en">
                  <span className={styles.lineLabel}>{t(lang, "pp.medicines")}:</span> {reading.medicines.map(medicineLabel).join(", ")}
                </p>
              )}
              {reading.procedures.length > 0 && (
                <p className={styles.line} lang="en">
                  {reading.procedures.join("; ")}
                </p>
              )}
              <p className={styles.machine}>{t(lang, "pp.machine")}</p>
            </section>
          )}

          {(paper.status === "read" || changed) && (
            <button type="button" className={appStyles.primaryBtn} onClick={() => onConfirm(kind, date)}>
              {paper.status === "read" ? t(lang, "pp.confirm", { name }) : t(lang, "pp.saveChanges")}
            </button>
          )}

          {paper.status === "confirmed" && !changed && reading.tests.length > 0 && onTests && (
            <button type="button" className={appStyles.secondaryBtn} onClick={onTests}>
              {t(lang, "lab.seeAll", { name })}
            </button>
          )}

          {suggestions.length > 0 && (
            <section className={styles.suggest} aria-labelledby="pp-suggest">
              <h2 id="pp-suggest" className={styles.foundTitle}>
                {t(lang, "pp.suggest", { name })}
              </h2>
              <ul className={styles.suggestList}>
                {suggestions.map((item) => (
                  <li key={item.id} className={styles.suggestRow}>
                    <span className={styles.suggestName} lang="en">
                      {item.labelEn}
                    </span>
                    <button type="button" className={appStyles.pickBtn} onClick={() => onAddToHistory(item)}>
                      {t(lang, "pp.add")}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {!paper.sample && (
        <button type="button" className={appStyles.dangerBtn} onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}>
          {confirmDelete ? t(lang, "pp.deleteConfirm") : t(lang, "pp.delete")}
        </button>
      )}

      {viewing !== null && <Viewer paper={paper} start={viewing} lang={lang} onClose={() => setViewing(null)} />}
    </div>
  );
}
