"use client";

import { useState } from "react";
import { t, type StringKey } from "@/i18n";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import { sortPapers } from "@/lib/papers/check";
import type { Paper } from "@/lib/papers/schema";
import type { Person } from "@/lib/people";
import appStyles from "../app.module.css";
import { Icon } from "../ui";
import { paperStatus, paperTitle } from "./labels";
import { PaperImage } from "./PaperImage";
import type { AddProblem } from "./usePapers";
import styles from "./papers.module.css";

/**
 * One person's old papers: take a photo, or choose photos or PDFs (each
 * photo is its own paper, more pages are added on the paper's screen; a PDF
 * is one paper with a page per PDF page), and
 * the list with each paper's state. Photos are saved before anything is sent.
 */
export function PapersView({
  lang,
  person,
  papers,
  live,
  memoryOnly,
  onAdd,
  onOpen,
  testReports = 0,
  onTests,
}: {
  lang: LanguageCode;
  person: Person;
  papers: Paper[];
  live: boolean;
  memoryOnly: boolean;
  /** Saves the photos; returns the problems (if any) and the papers added. */
  onAdd: (files: File[]) => Promise<{ added: Paper[]; problems: AddProblem[] }>;
  onOpen: (paperId: string) => void;
  /** Checked papers with test results; with any, a row opens their tests over time. */
  testReports?: number;
  onTests?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AddProblem | null>(null);

  const add = async (files: File[], openSingle: boolean) => {
    if (!files.length || busy) return;
    setBusy(true);
    setProblem(null);
    const { added, problems } = await onAdd(files);
    setBusy(false);
    setProblem(problems[0] ?? null);
    // One new photo: open it, so another page can be added straight away.
    if (openSingle && added.length === 1 && problems.length === 0) onOpen(added[0].id);
  };

  const list = sortPapers(papers);

  return (
    <div className={appStyles.body} lang={htmlLang(lang)}>
      <p className={styles.intro}>{t(lang, "pp.intro")}</p>

      {testReports > 0 && onTests && (
        <button type="button" className={appStyles.historyRow} onClick={onTests}>
          <span className={appStyles.historyText}>
            <span className={appStyles.historyName}>{t(lang, "lab.row")}</span>
            <span className={appStyles.historySub}>{testReports === 1 ? t(lang, "lab.rowNoteOne") : t(lang, "lab.rowNote", { n: testReports })}</span>
          </span>
          <Icon name="chevron" size={20} />
        </button>
      )}

      <div className={styles.addRow}>
        <label className={busy ? `${styles.addBtn} ${styles.addBusy}` : styles.addBtn}>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className={appStyles.hiddenInput}
            disabled={busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = ""; // allow the same file again
              void add(files, true);
            }}
          />
          <Icon name="camera" size={24} />
          <span>{t(lang, "pp.take")}</span>
        </label>
        <label className={busy ? `${styles.addBtnQuiet} ${styles.addBusy}` : styles.addBtnQuiet}>
          <input
            type="file"
            accept="image/*,application/pdf,.pdf"
            multiple
            className={appStyles.hiddenInput}
            disabled={busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []).slice(0, 10);
              e.target.value = "";
              void add(files, true);
            }}
          />
          <Icon name="list" size={22} />
          <span>{t(lang, "pp.choose")}</span>
        </label>
      </div>

      {problem && (
        <p className={styles.problem} role="alert">
          {t(lang, `pp.problem.${problem}` as StringKey)}
        </p>
      )}
      {memoryOnly && <p className={styles.problem}>{t(lang, "pp.memoryOnly")}</p>}
      {!live && papers.some((p) => p.status === "waiting") && <p className={styles.note}>{t(lang, "pp.notLive")}</p>}

      {list.length === 0 ? (
        <p className={styles.empty}>{t(lang, "pp.empty")}</p>
      ) : (
        <ul className={styles.list}>
          {list.map((paper) => {
            const status = paperStatus(paper, live, lang);
            return (
              <li key={paper.id}>
                <button type="button" className={styles.row} onClick={() => onOpen(paper.id)}>
                  <PaperImage paper={paper} index={0} className={styles.thumb} alt="" />
                  <span className={styles.rowText}>
                    <span className={styles.rowTitle}>{paperTitle(paper, lang)}</span>
                    <span className={`${styles.status} ${styles[status.tone]}`}>
                      {status.text}
                      {paper.pages > 1 ? ` · ${t(lang, "pp.pages", { n: paper.pages })}` : ""}
                    </span>
                  </span>
                  <Icon name="chevron" size={20} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className={styles.foot}>
        {t(lang, "hx.onPhone")} · {person.name}
      </p>
    </div>
  );
}
