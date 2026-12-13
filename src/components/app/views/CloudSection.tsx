"use client";

import { useId, useState } from "react";
import { t } from "@/i18n";
import type { ApiErrorCode } from "@/lib/api-errors";
import type { SignInMode } from "@/lib/client/cloud";
import { NOTICE_VERSION, type Consent } from "@/lib/cloud/protocol";
import { downloadRecords } from "@/lib/client/records-io";
import { formatTime } from "@/lib/format";
import type { LanguageCode } from "@/lib/languages";
import styles from "../app.module.css";
import { cloudErrorKey, CloudSignInForm, ConsentNotice } from "../CloudSignInForm";
import type { CloudStatus } from "../useCloud";

/**
 * The family's cloud backup: in Settings, and (with `required`) on the screen
 * that asks a phone with real records to sign in. Hidden when this server has none. Every
 * state says what is true right now; "Backed up" only after the server saved it.
 */
export function CloudSection({
  lang,
  status,
  mediaWaiting = null,
  onSignIn,
  onSyncNow,
  onReplace,
  onSignOut,
  onSignOutAndClear,
  onDeleteAccount,
  onAgree,
  required = false,
  onContinueHere,
}: {
  lang: LanguageCode;
  status: CloudStatus;
  /** Photos and recordings on this phone not in the backup yet (null: not known). */
  mediaWaiting?: number | null;
  onSignIn: (mode: SignInMode, email: string, password: string, consent: Consent | null, resetCode?: string) => Promise<ApiErrorCode | null>;
  onSyncNow: () => void;
  onReplace: () => void;
  /** Leaves the account without keeping this family's records (the "Cancel" of a choice). */
  onSignOut: () => void;
  /** Backs up, then signs out and removes the records from this phone. Returns an error when the backup could not finish. */
  onSignOutAndClear: () => Promise<ApiErrorCode | null>;
  /** Deletes the account and its backup (withdraws consent), then clears this phone. Returns an error, or null. */
  onDeleteAccount: () => Promise<ApiErrorCode | null>;
  /** Agrees to the privacy notice for the signed-in account (one that has not yet). Returns an error, or null. */
  onAgree: (consent: Consent) => Promise<ApiErrorCode | null>;
  /** An account is required: the sign-in form is open and cannot be closed. */
  required?: boolean;
  /** With `required`: carry on on the phone for now when the backup can't be reached. */
  onContinueHere?: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const [agreeBox, setAgreeBox] = useState(false);
  const [permissionBox, setPermissionBox] = useState(false);
  const [agreeing, setAgreeing] = useState(false);
  const [agreeError, setAgreeError] = useState<ApiErrorCode | "boxes" | null>(null);
  if (status.name === "off") return null;

  return (
    <section aria-labelledby={`${id}-cloud`} className={styles.recordsActions}>
      <h2 id={`${id}-cloud`} className={styles.sectionHead}>
        {t(lang, "cloud.title")}
      </h2>

      {status.name === "signedOut" && (
        <>
          <p className={styles.recordsNote} role={status.message ? "status" : undefined}>
            {t(
              lang,
              status.message === "signedOutRemote"
                ? "cloud.signedOutRemote"
                : required
                    ? "cloud.required"
                    : "cloud.note",
            )}
          </p>
          {!open && !required ? (
            <button type="button" className={styles.secondaryBtn} onClick={() => setOpen(true)}>
              {t(lang, "cloud.start")}
            </button>
          ) : (
            <CloudSignInForm
              lang={lang}
              note={t(lang, required ? "onb.accountNote" : "cloud.consent")}
              allowCreate
              createFirst={required}
              onCancel={required ? undefined : () => setOpen(false)}
              onContinueHere={required ? onContinueHere : undefined}
              onSubmit={async (mode, email, password, consent, resetCode) => {
                const code = await onSignIn(mode, email, password, consent, resetCode);
                if (!code) setOpen(false);
                return code;
              }}
            />
          )}
        </>
      )}

      {status.name === "needsConsent" && (
        <>
          <p className={styles.recordsNote} role="status">
            {t(lang, "cloud.consentNeeded")}
          </p>
          <ConsentNotice lang={lang} agree={agreeBox} permission={permissionBox} onAgree={setAgreeBox} onPermission={setPermissionBox} />
          {agreeError && (
            <p className={styles.cloudError} role="alert">
              {t(lang, agreeError === "boxes" ? "cloud.err.consent" : cloudErrorKey(agreeError))}
            </p>
          )}
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={agreeing}
            onClick={async () => {
              if (!agreeBox || !permissionBox) return setAgreeError("boxes");
              setAgreeing(true);
              setAgreeError(null);
              const code = await onAgree({ version: NOTICE_VERSION, familyPermission: true });
              setAgreeing(false);
              if (code) setAgreeError(code);
            }}
          >
            {t(lang, "cloud.agree")}
          </button>
          <button type="button" className={styles.ghostBtn} disabled={agreeing} onClick={onSignOut}>
            {t(lang, "cloud.cancel")}
          </button>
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
          {mediaWaiting !== null && mediaWaiting > 0 && (
            <p className={styles.recordsNote}>{t(lang, "cloud.mediaWaiting", { n: mediaWaiting })}</p>
          )}
          <button type="button" className={styles.secondaryBtn} disabled={status.name === "syncing"} onClick={onSyncNow}>
            {t(lang, status.name === "failed" ? "cloud.retry" : "cloud.syncNow")}
          </button>
          <p className={styles.recordsNote}>{t(lang, "cloud.signOutNote")}</p>
          {signOutError && (
            <p className={styles.cloudError} role="alert">
              {t(lang, "cloud.signOutFailed")}
            </p>
          )}
          {!confirmSignOut ? (
            <button type="button" className={styles.ghostBtn} onClick={() => setConfirmSignOut(true)}>
              {t(lang, "cloud.signOut")}
            </button>
          ) : (
            <>
              <p className={styles.cloudError} role="alert">
                {t(lang, "cloud.signOutConfirm")}
              </p>
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={signingOut || status.name === "syncing"}
                onClick={async () => {
                  setSigningOut(true);
                  setSignOutError(false);
                  const code = await onSignOutAndClear();
                  setSigningOut(false);
                  if (code) setSignOutError(true);
                }}
              >
                {t(lang, "cloud.signOutYes")}
              </button>
              <button type="button" className={styles.ghostBtn} disabled={signingOut} onClick={() => setConfirmSignOut(false)}>
                {t(lang, "cloud.cancel")}
              </button>
            </>
          )}
          {!confirmDelete ? (
            <button type="button" className={styles.ghostBtn} disabled={deleting} onClick={() => setConfirmDelete(true)}>
              {t(lang, "cloud.delete")}
            </button>
          ) : (
            <>
              <p className={styles.cloudStatus}>{t(lang, "cloud.deleteNote")}</p>
              <button type="button" className={styles.secondaryBtn} disabled={deleting} onClick={() => void downloadRecords()}>
                {t(lang, "records.download")}
              </button>
              {deleteError && (
                <p className={styles.cloudError} role="alert">
                  {t(lang, "cloud.deleteFailed")}
                </p>
              )}
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  setDeleteError(false);
                  const code = await onDeleteAccount();
                  setDeleting(false);
                  if (code) setDeleteError(true);
                }}
              >
                {t(lang, "cloud.deleteYes")}
              </button>
              <button type="button" className={styles.ghostBtn} disabled={deleting} onClick={() => setConfirmDelete(false)}>
                {t(lang, "cloud.cancel")}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
