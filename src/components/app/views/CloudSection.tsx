"use client";

import { useId, useState, type FormEvent } from "react";
import { t } from "@/i18n";
import type { StringKey } from "@/i18n/en";
import type { ApiErrorCode } from "@/lib/api-errors";
import { downloadRecords } from "@/lib/client/records-io";
import { formatTime } from "@/lib/format";
import type { LanguageCode } from "@/lib/languages";
import styles from "../app.module.css";
import type { CloudStatus } from "../useCloud";

function errorKey(code: ApiErrorCode): StringKey {
  if (code === "bad_login") return "cloud.err.badLogin";
  if (code === "email_taken") return "cloud.err.emailTaken";
  if (code === "weak_password" || code === "bad_request") return "cloud.err.weakPassword";
  if (code === "offline") return "cloud.err.offline";
  if (code === "rate_limited") return "cloud.err.busy";
  return "cloud.err.generic";
}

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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiErrorCode | null>(null);

  if (status.name === "off") return null;

  const submit = async (mode: "login" | "signup", e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (password.length < 8 || !email.includes("@")) {
      setError(password.length < 8 ? "weak_password" : "bad_login");
      return;
    }
    setBusy(true);
    setError(null);
    const code = await onSignIn(mode, email.trim(), password);
    setBusy(false);
    if (code) setError(code);
    else {
      setPassword("");
      setOpen(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-cloud`} className={styles.recordsActions}>
      <h2 id={`${id}-cloud`} className={styles.sectionHead}>
        {t(lang, "cloud.title")}
      </h2>

      {status.name === "signedOut" && (
        <>
          {status.message && (
            <p className={styles.recordsNote} role="status">
              {t(lang, status.message === "signedOutRemote" ? "cloud.signedOutRemote" : "cloud.note")}
            </p>
          )}
          <p className={styles.recordsNote}>{t(lang, "cloud.note")}</p>
          {!open ? (
            <button type="button" className={styles.secondaryBtn} onClick={() => setOpen(true)}>
              {t(lang, "cloud.start")}
            </button>
          ) : (
            <form className={styles.cloudForm} onSubmit={(e) => void submit("login", e)} noValidate>
              <p className={styles.recordsNote}>{t(lang, "cloud.consent")}</p>
              <label className={styles.cloudField} htmlFor={`${id}-email`}>
                <span className={styles.cloudLabel}>{t(lang, "cloud.email")}</span>
                <input
                  id={`${id}-email`}
                  className={styles.cloudInput}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className={styles.cloudField} htmlFor={`${id}-password`}>
                <span className={styles.cloudLabel}>{t(lang, "cloud.password")}</span>
                <input
                  id={`${id}-password`}
                  className={styles.cloudInput}
                  type="password"
                  autoComplete="current-password"
                  maxLength={72}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              {error && (
                <p className={styles.cloudError} role="alert">
                  {t(lang, errorKey(error))}
                </p>
              )}
              <button type="submit" className={styles.primaryBtn} disabled={busy}>
                {t(lang, "cloud.signIn")}
              </button>
              <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => void submit("signup")}>
                {t(lang, "cloud.create")}
              </button>
              <button type="button" className={styles.ghostBtn} disabled={busy} onClick={() => setOpen(false)}>
                {t(lang, "cloud.cancel")}
              </button>
            </form>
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
