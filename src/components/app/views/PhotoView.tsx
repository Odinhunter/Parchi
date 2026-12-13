import { t } from "@/i18n";
import { Avatar } from "@/components/people/Avatar";
import { firstName } from "@/components/people/PersonSwitch";
import type { LanguageCode } from "@/lib/languages";
import type { Person } from "@/lib/people";
import { SAMPLE_PRESCRIPTION_IMAGE } from "@/lib/sample";
import styles from "../app.module.css";
import { Icon, L } from "../ui";
import { withBase } from "@/lib/base-path";

/**
 * One optional photo of the prescription after speaking. Opens the camera on
 * phones (capture="environment") and the file picker on laptops.
 */
export function PhotoView({
  lang,
  sample,
  photoOnly,
  onPhoto,
  onSkip,
  onUseSample,
  person,
  tone,
}: {
  lang: LanguageCode;
  /** Whose visit this is, said as on the recording screen. */
  person: Person | null;
  tone: number;
  sample: boolean;
  photoOnly: boolean;
  onPhoto: (file: File) => void;
  onSkip: () => void;
  onUseSample: () => void;
}) {
  return (
    <>
      <div className={styles.body}>
        {person && (
          <p className={styles.meta}>
            <Avatar name={person.name} tone={tone} size="sm" />
            <span className={styles.metaStrong}>{t(lang, "forPerson", { name: firstName(person.name) })}</span>
          </p>
        )}
        {/* The sample already has its paper: say what the photo is for, not "take a photo". */}
        <h1 className={styles.screenTitle}>
          <L lang={lang} k={sample ? "photoSampleTitle" : "photoTitle"} big />
        </h1>
        {sample && <p className={styles.trust}>{t(lang, "photoSampleHint")}</p>}
        {sample ? (
          <figure className={styles.paper}>
            {/* eslint-disable-next-line @next/next/no-img-element -- static sample image; next/image adds an inline style the CSP blocks */}
            <img className={styles.paperImg} src={withBase(SAMPLE_PRESCRIPTION_IMAGE)} alt="Sample prescription" />
          </figure>
        ) : (
          <div className={styles.cameraArea}>
            <label className={styles.camera}>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className={styles.hiddenInput}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ""; // allow choosing the same file again
                  if (file) onPhoto(file);
                }}
              />
              <Icon name="camera" size={48} />
              <L lang={lang} k="takePhoto" big />
            </label>
          </div>
        )}
      </div>
      <div className={styles.footer}>
        {sample ? (
          <button type="button" className={styles.primaryBtn} onClick={onUseSample}>
            <Icon name="camera" />
            <L lang={lang} k="useSamplePhoto" />
          </button>
        ) : (
          !photoOnly && (
            <button type="button" className={styles.secondaryBtn} onClick={onSkip}>
              <L lang={lang} k="skipPhoto" />
            </button>
          )
        )}
      </div>
    </>
  );
}
