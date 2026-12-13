"use client";

import { useId, useState } from "react";
import { t } from "@/i18n";
import type { ApiErrorCode } from "@/lib/api-errors";
import { downloadRecords } from "@/lib/client/records-io";
import { formatTime } from "@/lib/format";
import type { LanguageCode } from "@/lib/languages";
import styles from "../app.module.css";
import { CloudSignInForm } from "../CloudSignInForm";
import type { CloudStatus } from "../useCloud";

/**
 * Settings: the family's cloud backup. Hidden when this server has none. Every
 * state says what is true right now; "Backed up" only after the server saved it.
 */
export function CloudSection({
  lang,
  status,
  onSignIn,
  onSyncNow,
  onReplace,
  onSignOut,
}: {
  lang: LanguageCode;
  status: CloudStatus;
  onSignIn: (mode: "login" | "signup", email: string, password: string) => Promise<ApiErrorCode | null>;
  onSyncNow: () => void;
  onReplace: () => void;
  onSignOut: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (status.name === "off") return null;

  return (
    <section aria-labelledby={`${id}-cloud`} className={styles.recordsActions}>
      <h2 id={`${id}-cloud`} className={styles.sectionHead}>
        {t(lang, "cloud.title")}
      </h2>

      {status.name === "signedOut" && (
        <>
          <p className={styles.recordsNote} role={status.message ? "status" : undefined}>
            {t(lang, status.message === "signedOutRemote" ? "cloud.signedOutRemote" : "cloud.note")}
          </p>
          {!open ? (
            <button type="button" className={styles.secondaryBtn} onClick={() => setOpen(true)}>
              {t(lang, "cloud.start")}
            </button>
          ) : (
            <CloudSignInForm
              lang={lang}
              note={t(lang, "cloud.consent")}
              allowCreate
              onCancel={() => setOpen(false)}
              onSubmit={async (mode, email, password) => {
                const code = await onSignIn(mode, email, password);
                if (!code) setOpen(false);
                return code;
              }}
            />
          )}
        </>
      )}

      {status.name === "needsChoice" && (
        <>
          <p className={styles.cloudStatus}>{t(lang, "cloud.choice", { email: status.email })}</p>
          <p className={styles.recordsNote}>{t(lang, "cloud.choiceNote")}</p>
          <button type="button" className={styles.secondaryBtn} onClick={() => void downloadRecords()}>
            {t(lang, "records.download")}
          </button>
          <button type="button" className={styles.dangerBtn} onClick={onReplace}>
            {t(lang, "cloud.replace")}
          </button>
          <button type="button" className={styles.ghostBtn} onClick={onSignOut}>
            {t(lang, "cloud.cancel")}
          </button>
        </>
      )}

      {(status.name === "syncing" || status.name === "backedUp" || status.name === "failed") && (
        <>
          <p className={styles.recordsNote}>{t(lang, "cloud.backingUpTo", { email: status.email })}</p>
          <p className={status.name === "failed" ? styles.cloudError : styles.cloudStatus} role="status" aria-live="polite">
            {status.name === "syncing"
              ? t(lang, "cloud.syncing")
              : status.name === "backedUp"
                ? t(lang, "cloud.backedUp", { time: formatTime(status.at, lang) })
                : t(lang, "cloud.failed")}
          </p>
          <button type="button" className={styles.secondaryBtn} disabled={status.name === "syncing"} onClick={onSyncNow}>
            {t(lang, status.name === "failed" ? "cloud.retry" : "cloud.syncNow")}
          </button>
          <button type="button" className={styles.ghostBtn} onClick={onSignOut}>
            {t(lang, "cloud.signOut")}
          </button>
        </>
      )}
    </section>
  );
}
