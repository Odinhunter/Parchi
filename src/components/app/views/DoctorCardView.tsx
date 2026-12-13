"use client";

import { useEffect, useMemo, useState } from "react";
import { cardHistory, GAP_WORD } from "@/lib/background/card";
import { holderRole } from "@/lib/relations";
import type { KinLine } from "@/lib/background/kin";
import type { Background } from "@/lib/background/schema";
import { buildDoctorCard, CARD_VISIT_LIMIT, type CardMedicine } from "@/lib/doctor-card";
import { personAge, type Person } from "@/lib/people";
import { isDoctorSaid, type Speaker } from "@/lib/plan";
import type { Visit } from "@/lib/types";
import styles from "../app.module.css";
import { Icon, SourceDot } from "../ui";
import { withBase } from "@/lib/base-path";
import { medicineLabel, nameCheck, paperReading, sortPapers } from "@/lib/papers/check";
import type { Paper, PaperKind } from "@/lib/papers/schema";
import { PaperImage } from "../papers/PaperImage";
import { useTrends } from "../labs/useTrends";
import { CARD_TREND_LIMIT, cardTrends, foldablePapers } from "@/lib/labs/card";

/**
 * One screen for the next doctor. Always in English, whatever language the
 * patient uses, and medicine names exactly as they were written or said.
 */

const TIMING_WORD = { morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" } as const;
const FOOD_WORD = {
  before_food: "before food",
  after_food: "after food",
  with_food: "with food",
  empty_stomach: "empty stomach",
} as const;
const SEX_WORD = { F: "Female", M: "Male", other: "Other" } as const;
const PAPER_WORD: Record<PaperKind, string> = { prescription: "Prescription", lab: "Test report", discharge: "Hospital paper", other: "Paper" };
const dayDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return shortDate.format(new Date(y, m - 1, d));
};
const SAID_BY: Record<Speaker, string> = {
  doctor: "Doctor said",
  patient: "Patient said",
  family: "Family said",
  chemist: "Chemist said",
  unknown: "Speaker not known",
};
const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (ms: number) => shortDate.format(ms);
const isToday = (ms: number, now: number) => new Date(ms).toDateString() === new Date(now).toDateString();

function medicineDetails(m: CardMedicine): string {
  const parts: string[] = [];
  if (m.dose) parts.push(m.dose);
  parts.push(m.timing.length > 0 ? m.timing.map((x) => TIMING_WORD[x]).join(", ") : "time not said");
  if (m.food) parts.push(FOOD_WORD[m.food]);
  parts.push(m.day !== null && m.days !== null ? `day\u00a0${m.day}\u00a0of\u00a0${m.days}` : "duration not said");
  return parts.join(" · ");
}

/** Who said it, in words (the dot alone is too easy to miss), and who it was for. */
function Source({ speaker, forWhom }: { speaker: Speaker; forWhom: string }) {
  return (
    <span className={styles.dcSource}>
      <SourceDot doctor={isDoctorSaid(speaker)} />
      {SAID_BY[speaker]}
      {forWhom !== "self" && <span className={styles.dcFlag}>for {forWhom}</span>}
    </span>
  );
}

export function DoctorCardView({
  person,
  visits,
  background = null,
  papers = [],
  now,
  onPlay,
  heading: H = "h2",
  holder = null,
  kin = [],
}: {
  person: Person | null;
  /** This person's visits only. */
  visits: Visit[];
  /** This person's health history, if any. */
  background?: Background | null;
  /** This person's old papers; only those the family checked are shown. */
  papers?: Paper[];
  now: number;
  onPlay: (visit: Visit) => void;
  /** h3 when the card is shown inside another page (the front page's preview). */
  heading?: "h2" | "h3";
  /** The phone holder, so "family said (Lakshmi)" can add who she is to the patient. */
  holder?: Person | null;
  /** Family history from blood relatives' own records on this phone (kinHistory). */
  kin?: KinLine[];
}) {
  const card = buildDoctorCard(visits, now);
  const reports = sortPapers(papers.filter((p) => p.status === "confirmed"));
  const unchecked = papers.filter((p) => p.status !== "confirmed").length;
  const [paperShown, setPaperShown] = useState<string | null>(null);
  // Tests across reports. The card shows at once; these lines join when the matcher has loaded.
  const trends = useTrends(papers, person?.id ?? null);
  const trendLines = useMemo(() => (trends ? cardTrends(trends.series) : []), [trends]);
  const [allTrends, setAllTrends] = useState(false);
  const [allReports, setAllReports] = useState(false);
  const shownTrends = allTrends ? trendLines : trendLines.slice(0, CARD_TREND_LIMIT);
  // Older test reports already wholly on the trend lines are folded away, so the card stays short
  // without hiding anything: any paper with something more on it stays.
  const folded = useMemo(() => (trends ? foldablePapers(reports, trends.series, person?.name ?? null) : new Set<string>()), [trends, reports, person?.name]);
  const shownReports = allReports ? reports : reports.filter((p) => !folded.has(p.id));
  // The phone holder answering for someone else: say who they are to the patient.
  const role = holder && person && holder.id !== person.id ? holderRole(person, holder.sex) : null;
  const sameFirst = (a: string, b: string) => a.trim().split(/\s+/)[0].toLowerCase() === b.trim().split(/\s+/)[0].toLowerCase();
  const history = cardHistory(background, card.takingNow, (answerer) => (role && holder && sameFirst(answerer, holder.name) ? role : null), kin);
  const hasHistory = history.sections.length > 0;
  // When every history line has the same source, it is said once under the heading.
  const sources = new Set(history.sections.flatMap((sec) => sec.lines.map((l) => l.source)).filter(Boolean));
  const oneHistorySource = sources.size === 1 ? [...sources][0] : null;
  const [photo, setPhoto] = useState<{ id: string; src: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shownVisits = showAll ? card.visits : card.visits.slice(0, CARD_VISIT_LIMIT);
  // When every current medicine has the same source, it is said once under the heading.
  const first = card.takingNow[0];
  const oneSource =
    first && card.takingNow.every((m) => m.speaker === first.speaker && m.forWhom === first.forWhom) ? first : null;

  // Release the photo's temporary URL when it is closed or the screen is left.
  useEffect(
    () => () => {
      if (photo?.src.startsWith("blob:")) URL.revokeObjectURL(photo.src);
    },
    [photo],
  );

  const togglePhoto = (visit: Visit) => {
    if (photo?.id === visit.id) return setPhoto(null);
    if (visit.photo && visit.photoType) {
      setPhoto({ id: visit.id, src: URL.createObjectURL(new Blob([visit.photo], { type: visit.photoType })) });
    } else if (visit.photoUrl) setPhoto({ id: visit.id, src: withBase(visit.photoUrl) });
  };

  const age = person ? personAge(person, now) : null;
  const facts = [
    age !== null ? `${age} years` : "age not given",
    person?.sex ? SEX_WORD[person.sex] : "sex not given",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={styles.body} lang="en">

      <div className={styles.dcHead}>
        <div className={styles.dcWho}>
          <p className={styles.dcName}>{person?.name ?? "Name not given"}</p>
          <p className={styles.dcFacts}>{facts}</p>
          {/* Allergies first: the one thing a doctor must not miss. Left out when never asked. */}
          {history.allergies.state !== "notAsked" && (
            <p className={history.allergies.state === "listed" ? styles.dcAllergy : styles.dcAllergyQuiet}>{history.allergies.text}</p>
          )}
        </div>
      </div>

      <section className={styles.dcSection} aria-labelledby="dc-now">
        <H id="dc-now" className={styles.dcTitle}>
          Taking now
        </H>
        {oneSource && <Source speaker={oneSource.speaker} forWhom={oneSource.forWhom} />}
        {card.takingNow.length === 0 ? (
          <p className={styles.dcEmpty}>No current medicines recorded</p>
        ) : (
          <ul className={styles.dcList}>
            {card.takingNow.map((m) => (
              <li key={m.key} className={styles.dcMed}>
                <span className={styles.dcMedName}>
                  {m.name} {m.strength ?? <span className={styles.dcMissing}>strength not said</span>}
                  {/* A family check never hides the doubt: the doctor still sees the name was unclear. */}
                  {m.nameStatus === "unclear" && (
                    <span className={styles.dcFlag}>
                      {m.checkedAt
                        ? `name unclear on photo; family checked the paper on ${formatDate(m.checkedAt)}`
                        : "name unclear, check prescription"}
                    </span>
                  )}
                  {m.nameStatus === "verified" && <span className={styles.dcOk}>matches photo</span>}
                </span>
                <span className={styles.dcMedDetail}>
                  {/* "day 3 of 30" already dates the course; the start date is only needed without it. */}
                  {medicineDetails(m)}
                  {m.days === null && <> · since {formatDate(m.startedAt)}</>}
                </span>
                {!oneSource && <Source speaker={m.speaker} forWhom={m.forWhom} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {(card.patientSays.length > 0 || hasHistory) && (
        <section className={styles.dcPatient} aria-labelledby="dc-patient">
          <H id="dc-patient" className={styles.dcTitle}>
            Patient says
          </H>
          {oneHistorySource && <p className={styles.dcSource}>Health history: {oneHistorySource}</p>}
          {history.sections.map((sec) => (
            <div key={sec.topic} className={styles.dcHistory}>
              <p className={styles.dcHistoryTitle}>{sec.title}</p>
              {sec.lines.length > 0 && (
                <ul className={styles.dcList}>
                  {sec.lines.map((l) => (
                    <li key={l.key} className={styles.dcNote}>
                      <span className={styles.dcMedName}>
                        {l.text}
                        {l.unsure && <span className={styles.dcFlag}>unsure, please ask</span>}
                      </span>
                      {l.detail && <span className={styles.dcMedDetail}>{l.detail}</span>}
                      {l.source && !oneHistorySource && <span className={styles.dcSource}>{l.source}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {sec.empty && <p className={styles.dcMuted}>{sec.empty}</p>}
            </div>
          ))}
          {background && history.gaps.length > 0 && (
            <p className={styles.dcMuted}>Not asked yet: {history.gaps.map((g) => GAP_WORD[g]).join(", ")}</p>
          )}
          {card.patientSays.length > 0 && hasHistory && <p className={styles.dcHistoryTitle}>Said at visits</p>}
          <ul className={styles.dcList}>
            {card.patientSays.map((n) => (
              <li key={n.key} className={styles.dcNote}>
                <span className={styles.dcNoteDate}>{formatDate(n.at)}</span> {n.text}
                {n.forWhom !== "self" && <span className={styles.dcFlag}>for {n.forWhom}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(reports.length > 0 || unchecked > 0) && (
        <section className={styles.dcSection} aria-labelledby="dc-reports">
          <H id="dc-reports" className={styles.dcTitle}>
            From reports
          </H>
          <p className={styles.dcSource}>Read by machine from photos the family checked. See the original.</p>
          {trendLines.length > 0 && (
            <div className={styles.dcTrends}>
              <p className={styles.dcTrendsTitle}>Over time (high and low as printed on each report)</p>
              <ul className={styles.dcList}>
                {shownTrends.map((tr) => (
                  <li key={tr.key} className={`${styles.dcNote} ${styles.dcTrend}`}>
                    <span className={styles.dcMedName}>{tr.title}</span>
                    <span className={styles.dcTrendLine}>{tr.line}</span>
                    {tr.printedAs && <span className={styles.dcMedDetail}>Printed as: {tr.printedAs}</span>}
                    {tr.notOnLine > 0 && (
                      <span className={styles.dcMedDetail}>
                        {tr.notOnLine} more {tr.notOnLine === 1 ? "result" : "results"} in another unit or not a number, see the reports
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {!allTrends && trendLines.length > CARD_TREND_LIMIT && (
                <button type="button" className={styles.ghostBtn} onClick={() => setAllTrends(true)}>
                  Show all {trendLines.length} tests over time
                </button>
              )}
            </div>
          )}
          <ul className={styles.dcList}>
            {shownReports.map((paper) => {
              const r = paperReading(paper);
              const date = paper.date ?? r?.date ?? null;
              const name = r?.patientName ?? null;
              const mismatch = name && person ? nameCheck(name, person.name) === "mismatch" : false;
              return (
                <li key={paper.id} className={styles.dcVisit}>
                  <p className={styles.dcVisitHead}>
                    <span className={styles.dcVisitDate}>{date ? dayDate(date) : "Date not clear"}</span>{" "}
                    {PAPER_WORD[paper.kind ?? r?.kind ?? "other"]}
                    {r?.facility ? ` · ${r.facility}` : ""}
                  </p>
                  {mismatch && <p className={styles.dcMedDetail}><span className={styles.dcFlag}>name on paper: {name}; family says it is theirs</span></p>}
                  {r && r.tests.length > 0 && (
                    <ul className={styles.dcList}>
                      {r.tests.map((tst, i) => {
                        const level = tst.outside ?? tst.flag;
                        return (
                          <li key={i} className={styles.dcNote}>
                            <span className={styles.dcMedName}>
                              {tst.name}: {tst.value}
                              {tst.unit ? ` ${tst.unit}` : ""}
                              {level && <span className={styles.dcFlag}>{level === "high" ? "high" : "low"} for printed range</span>}
                              {tst.unclear && <span className={styles.dcFlag}>unclear, see photo</span>}
                              {tst.inPdf && <span className={styles.dcOk}>matches PDF text</span>}
                            </span>
                            {tst.range && <span className={styles.dcMedDetail}>Range on report: {tst.range}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {r && r.diagnoses.length > 0 && <p className={styles.dcMedDetail}>Diagnosis on paper: {r.diagnoses.join("; ")}</p>}
                  {r && r.medicines.length > 0 && (
                    <p className={styles.dcMedDetail}>Medicines on paper: {r.medicines.map(medicineLabel).join(", ")}</p>
                  )}
                  {r && r.procedures.length > 0 && <p className={styles.dcMedDetail}>Procedures on paper: {r.procedures.join("; ")}</p>}
                  <div className={styles.dcActions}>
                    <button type="button" className={styles.dcBtn} onClick={() => setPaperShown(paperShown === paper.id ? null : paper.id)} aria-expanded={paperShown === paper.id}>
                      <Icon name="camera" size={16} /> Original
                    </button>
                  </div>
                  {paperShown === paper.id && <PaperImage paper={paper} index={0} className={styles.paperImg} alt={`${PAPER_WORD[paper.kind ?? "other"]} photo`} />}
                </li>
              );
            })}
          </ul>
          {shownReports.length < reports.length && (
            <button type="button" className={styles.ghostBtn} onClick={() => setAllReports(true)}>
              Show {reports.length - shownReports.length} older {reports.length - shownReports.length === 1 ? "report" : "reports"}, already in the lines above
            </button>
          )}
          {unchecked > 0 && (
            <p className={styles.dcMuted}>
              {unchecked} more {unchecked === 1 ? "paper" : "papers"} not yet checked by the family
            </p>
          )}
        </section>
      )}

      <section className={styles.dcSection} aria-labelledby="dc-visits">
        <H id="dc-visits" className={styles.dcTitle}>
          Visits
        </H>
        {card.visits.length === 0 ? (
          <p className={styles.dcEmpty}>No visits recorded</p>
        ) : (
          <ul className={styles.dcList}>
            {shownVisits.map((cv) => {
              const visit = visits.find((v) => v.id === cv.id);
              if (!visit) return null;
              const hasAudio = !!(visit.audio || visit.audioUrl);
              const hasPhoto = !!(visit.photo || visit.photoUrl);
              return (
                <li key={cv.id} className={styles.dcVisit}>
                  <p className={styles.dcVisitHead}>
                    <span className={styles.dcVisitDate}>{isToday(cv.at, now) ? "Today" : formatDate(cv.at)}</span>{" "}
                    {cv.problem ?? "Problem not said"}
                  </p>
                  {/* Medicines still taken are already under "Taking now"; only the rest are listed. */}
                  {cv.medicines.length > 0 && (
                    <p className={styles.dcMedDetail}>
                      {cv.medicines
                        .filter((m) => !m.stillTaking)
                        .map((m) => m.label)
                        .join(", ")}
                      {cv.medicines.some((m) => m.stillTaking) && (
                        <span className={styles.dcMuted}>
                          {cv.medicines.every((m) => m.stillTaking)
                            ? "Medicines listed under Taking now"
                            : `; ${cv.medicines.filter((m) => m.stillTaking).length} more under Taking now`}
                        </span>
                      )}
                    </p>
                  )}
                  {cv.nextStep && <p className={styles.dcMedDetail}>Next: {cv.nextStep}</p>}
                  <Source speaker={cv.speaker} forWhom={cv.forWhom} />
                  {(hasAudio || hasPhoto) && (
                    <div className={styles.dcActions}>
                      {hasAudio && (
                        <button type="button" className={styles.dcBtn} onClick={() => onPlay(visit)}>
                          <Icon name="play" size={16} /> Recording
                        </button>
                      )}
                      {hasPhoto && (
                        <button
                          type="button"
                          className={styles.dcBtn}
                          onClick={() => togglePhoto(visit)}
                          aria-expanded={photo?.id === visit.id}
                        >
                          <Icon name="camera" size={16} /> Prescription
                        </button>
                      )}
                    </div>
                  )}
                  {photo?.id === visit.id && (
                    // eslint-disable-next-line @next/next/no-img-element -- local photo; next/image adds an inline style the CSP blocks
                    <img className={styles.paperImg} src={photo.src} alt={`Prescription from ${formatDate(cv.at)}`} />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!showAll && card.visits.length > CARD_VISIT_LIMIT && (
          <button type="button" className={styles.ghostBtn} onClick={() => setShowAll(true)}>
            Show all {card.visits.length} visits
          </button>
        )}
      </section>

      <p className={styles.dcFoot}>
        Made on the patient&apos;s phone from recordings and prescription photos. Not a prescription. Please check
        before acting on it.
      </p>
    </div>
  );
}
