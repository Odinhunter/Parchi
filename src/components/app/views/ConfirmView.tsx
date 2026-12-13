import { t } from "@/i18n";
import { Avatar } from "@/components/people/Avatar";
import { firstName } from "@/components/people/PersonSwitch";
import { htmlLang, type LanguageCode } from "@/lib/languages";
import type { Candidate } from "@/lib/medicine-match";
import type { Person } from "@/lib/people";
import { isDoctorSaid, type Medicine } from "@/lib/plan";
import type { Draft } from "@/lib/types";
import styles from "../app.module.css";
import { Icon, L, SourceDot } from "../ui";
import { PlanCard } from "./PlanCard";

/**
 * The read-back: the most important step. The plan is read aloud as the screen
 * opens, and nothing is saved until "yes". One answer to accept it, one to
 * change it by voice; a medicine the doctor did not prescribe can be removed,
 * with Undo.
 */
export function ConfirmView({
  lang,
  draft,
  person,
  tone,
  speaking,
  onHearAgain,
  onYes,
  onChange,
  onRemove,
  onPick,
  removed,
  onUndo,
  saving,
}: {
  lang: LanguageCode;
  draft: Draft;
  person: Person | null;
  /** The person's fixed colour. */
  tone: number;
  speaking: boolean;
  onHearAgain: () => void;
  onYes: () => void;
  /** Say what to change. */
  onChange: () => void;
  /** Remove a medicine the doctor did not prescribe. */
  onRemove: (id: string) => void;
  /** Pick the right product when the list offered a few. */
  onPick: (id: string, c: Candidate) => void;
  /** The medicine just removed, so it can be put back. */
  removed: Medicine | null;
  onUndo: () => void;
  /** The visit is being saved: the answers are disabled so it cannot be saved twice. */
  saving: boolean;
}) {
  const fromList = draft.plan.medicines.some((m) => m.salt || (m.candidates?.length ?? 0) > 0);
  const unchecked = draft.plan.medicines.some((m) => m.nameStatus === "unverified");
  const doctor = isDoctorSaid(draft.plan.speaker);
  // Names to check against the paper: said once more right next to "Yes, correct", so it is not missed.
  const unclear = draft.plan.medicines.filter((m) => m.nameStatus === "unclear").length;
  // One note at most: how the names were checked.
  const note = fromList ? "fromListNote" : unchecked ? (draft.photo || draft.sample ? "namesFromPhotoOnly" : "namesNotChecked") : null;
  return (
    <>
      <div className={styles.body}>
        <div className={styles.section}>
          <div className={styles.headRow}>
            <h1 className={styles.screenTitle}>
              {person ? <L lang={lang} k="checkVisitOf" vars={{ name: firstName(person.name) }} big /> : <L lang={lang} k="isThisRight" big />}
            </h1>
            <button
              type="button"
              className={speaking ? styles.hearBtnOn : styles.hearBtn}
              onClick={onHearAgain}
              aria-busy={speaking}
              lang={htmlLang(lang)}
            >
              <Icon name="speaker" size={22} />
              {t(lang, "hearSummary")}
            </button>
          </div>
          <p className={styles.trust} lang={htmlLang(lang)}>
            {t(lang, "draftNote")}
          </p>
        </div>
        <p className={styles.meta} lang={htmlLang(lang)}>
          {person && (
            <>
              <Avatar name={person.name} tone={tone} size="sm" />
              <span className={styles.metaStrong}>{t(lang, "forPerson", { name: firstName(person.name) })}</span>
            </>
          )}
          <span className={styles.metaItem}>
            <SourceDot doctor={doctor} />
            {t(lang, doctor ? "doctorSaid" : "patientSaid")}
          </span>
          {draft.sample && <span className={styles.metaPill}>{t(lang, "sampleMode")}</span>}
        </p>
        {removed && (
          <div className={styles.undo} role="status" lang={htmlLang(lang)}>
            <span>{t(lang, "removedMedicine", { name: removed.name })}</span>
            <button type="button" className={styles.undoBtn} onClick={onUndo}>
              {t(lang, "undo")}
            </button>
          </div>
        )}
        <PlanCard plan={draft.plan} lang={lang} onRemove={onRemove} onPick={onPick} />
        {note && (
          <p className={styles.note} lang={htmlLang(lang)}>
            {t(lang, note)}
          </p>
        )}
      </div>
      <div className={styles.footer}>
        {unclear > 0 && (
          <p className={styles.openCheck} lang={htmlLang(lang)}>
            <Icon name="alert" size={20} />
            <span>{unclear === 1 ? t(lang, "namesToCheckOne") : t(lang, "namesToCheck", { n: unclear })}</span>
          </p>
        )}
        <button type="button" className={styles.primaryBtn} onClick={onYes} disabled={saving} aria-busy={saving}>
          {saving ? <span className={styles.spinner} aria-hidden="true" /> : <Icon name="check" size={28} />}
          <L lang={lang} k="saveVisit" big />
        </button>
        <button type="button" className={styles.secondaryBtn} onClick={onChange} disabled={saving}>
          <Icon name="mic" />
          <L lang={lang} k="changeByVoice" />
        </button>
      </div>
    </>
  );
}
