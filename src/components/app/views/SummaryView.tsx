import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { firstName } from "@/components/people/PersonSwitch";
import { formatDate } from "@/lib/format";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import type { Person } from "@/lib/people";
import { isDoctorSaid } from "@/lib/plan";
import type { Visit } from "@/lib/types";
import styles from "../app.module.css";
import { both, Icon, L, SourceDot } from "../ui";
import { PlanCard } from "./PlanCard";
import { withBase } from "@/lib/base-path";

/**
 * Right after "yes": a short saved moment with the way to hear the plan again
 * and on to today's medicines. Opened from Visits: the plan itself, with
 * Hear it again, the photo and the doctor's recording.
 */
export function SummaryView({
  lang,
  visit,
  person,
  justSaved,
  now,
  speaking,
  onHearAgain,
  onPlayRecording,
  onDoctorCard,
  onHome,
  onCheck,
}: {
  lang: LanguageCode;
  visit: Visit;
  person: Person | null;
  justSaved: boolean;
  now: number;
  speaking: boolean;
  /** Read the plan aloud again, in the person's language. */
  onHearAgain: () => void;
  onPlayRecording: (() => void) | null;
  /** After saving: the Doctor card, for another check while still at the clinic. */
  onDoctorCard: () => void;
  onHome: () => void;
  /** Opens the check sheet for an unclear medicine name. */
  onCheck: (medicineId: string) => void;
}) {
  const doctor = isDoctorSaid(visit.plan.speaker);
  const hasPhoto = !!(visit.photo || visit.photoUrl);
  const [photoSrc, setPhotoSrc] = useState<string | null>(null);

  // Release the photo's temporary URL when leaving the screen.
  useEffect(
    () => () => {
      if (photoSrc?.startsWith("blob:")) URL.revokeObjectURL(photoSrc);
    },
    [photoSrc],
  );

  const togglePhoto = () => {
    if (photoSrc) return setPhotoSrc(null);
    if (visit.photo && visit.photoType) setPhotoSrc(URL.createObjectURL(new Blob([visit.photo], { type: visit.photoType })));
    else if (visit.photoUrl) setPhotoSrc(withBase(visit.photoUrl));
  };

  const hear = (
    <button type="button" className={speaking ? styles.hearBtnOn : styles.hearBtn} onClick={onHearAgain} aria-busy={speaking}>
      <Icon name="speaker" size={22} />
      {t(lang, "hearSummary")}
    </button>
  );

  // Still to check after saving: the receipt keeps the open question, and opens the check.
  const toCheck = visit.plan.medicines.filter((m) => m.nameStatus === "unclear" && !m.checkedAt);

  if (justSaved) {
    return (
      <>
        <div className={styles.body}>
          <div className={styles.savedMoment} role="status" lang={htmlLang(lang)}>
            <svg className={styles.savedCheck} viewBox="0 0 52 52" aria-hidden="true">
              <circle cx="26" cy="26" r="24" />
              <path d="M15 27l7 7 15-16" />
            </svg>
            <h1 className={styles.savedTitle}>
              {person ? t(lang, "savedFor", { name: firstName(person.name) }) : t(lang, "saved")}
            </h1>
            {hear}
          </div>
          {toCheck.length > 0 && (
            <button type="button" className={styles.openCheck} onClick={() => onCheck(toCheck[0].id)} aria-haspopup="dialog" lang={htmlLang(lang)}>
              <Icon name="alert" size={20} />
              <span>
                {toCheck.length === 1 ? t(lang, "namesToCheckOne") : t(lang, "namesToCheck", { n: toCheck.length })}
                {" · "}
                <span lang="en">{toCheck.map((m) => m.name).join(", ")}</span>
              </span>
              <Icon name="chevron" size={18} />
            </button>
          )}
        </div>
        <div className={styles.footer}>
          <button type="button" className={styles.primaryBtn} onClick={onDoctorCard}>
            <Icon name="card" />
            <L lang={lang} k="showDoctorCard" />
          </button>
          <button type="button" className={styles.ghostBtn} onClick={onHome}>
            <L lang={lang} k="backHome" />
          </button>
        </div>
      </>
    );
  }

  return (
    <div className={styles.body}>
      {/* Which visit and whose, then the one action: hear it again. */}
      <div className={styles.headRow}>
        <h1 className={styles.screenTitle} lang={htmlLang(lang)}>
          {formatDate(visit.createdAt, lang)}
        </h1>
        {hear}
      </div>
      <p className={styles.meta} lang={htmlLang(lang)}>
        {person && <span className={styles.metaStrong}>{t(lang, "forPerson", { name: firstName(person.name) })}</span>}
        <span className={styles.metaItem}>
          <SourceDot doctor={doctor} />
          {t(lang, doctor ? "doctorSaid" : "patientSaid")}
        </span>
        {visit.sample && <span className={styles.metaPill}>{t(lang, "sampleMode")}</span>}
      </p>
      <PlanCard plan={visit.plan} lang={lang} course={{ startedAt: visit.createdAt, now }} onCheck={onCheck} />
      {(hasPhoto || onPlayRecording) && (
        <div className={styles.inlineActions} lang={htmlLang(lang)}>
          {hasPhoto && (
            <button type="button" className={styles.pillBtn} onClick={togglePhoto} aria-expanded={!!photoSrc} aria-label={both(lang, "showPrescription")}>
              <Icon name="camera" size={20} />
              {t(lang, "showPrescription")}
            </button>
          )}
          {onPlayRecording && (
            <button type="button" className={styles.pillBtn} onClick={onPlayRecording} aria-label={both(lang, "playRecording")}>
              <Icon name="play" size={20} />
              {t(lang, "playRecording")}
            </button>
          )}
        </div>
      )}
      {photoSrc && (
        <figure className={styles.paper}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local photo from this device; next/image adds an inline style the CSP blocks */}
          <img className={styles.paperImg} src={photoSrc} alt={t(lang, "showPrescription")} />
        </figure>
      )}
    </div>
  );
}
