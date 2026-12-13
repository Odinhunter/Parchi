"use client";

import { useId, useState, type FormEvent } from "react";
import { t } from "@/i18n";
import type { StringKey } from "@/i18n/en";
import { isServerErrorCode, type ApiErrorCode } from "@/lib/api-errors";
import type { LanguageCode } from "@/lib/languages";
import styles from "./app.module.css";

export function cloudErrorKey(code: ApiErrorCode): StringKey {
  if (code === "bad_login") return "cloud.err.badLogin";
  if (code === "email_taken") return "cloud.err.emailTaken";
  if (code === "weak_password" || code === "bad_request") return "cloud.err.weakPassword";
  if (code === "offline") return "cloud.err.offline";
  if (code === "rate_limited") return "cloud.err.busy";
  return "cloud.err.generic";
}

/**
 * Email and password for cloud backup, used in Settings (sign in or create an
 * account), in onboarding, and on the screen that asks a phone with real
 * records to sign in (an account is required for them).
 */
export function CloudSignInForm({
  lang,
  note,
  allowCreate,
  createFirst = false,
  onSubmit,
  onCancel,
  onContinueHere,
}: {
  lang: LanguageCode;
  note: string;
  allowCreate: boolean;
  /** A new family: "Create account" is the main button (and what Enter does). */
  createFirst?: boolean;
  /** Returns an error code, or null when signed in. */
  onSubmit: (mode: "login" | "signup", email: string, password: string) => Promise<ApiErrorCode | StringKey | null>;
  /** Left out where an account is required: there is nothing to go back to. */
  onCancel?: () => void;
  /** Where an account is required: lets the family carry on on the phone when the backup can't be reached. */
  onContinueHere?: () => void;
}) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<StringKey | null>(null);
  // The last try failed because the backup was out of reach (not a wrong password or a taken email).
  const [unreachable, setUnreachable] = useState(false);

  const submit = async (mode: "login" | "signup", e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!email.includes("@")) return setError("cloud.err.badLogin");
    if (password.length < 8) return setError("cloud.err.weakPassword");
    setBusy(true);
    setError(null);
    const result = await onSubmit(mode, email.trim(), password);
    setBusy(false);
    if (result) setError(result.startsWith("cloud.") ? (result as StringKey) : cloudErrorKey(result as ApiErrorCode));
    const blocked = result === "bad_login" || result === "email_taken" || result === "weak_password" || result === "bad_request" || result === "rate_limited";
    setUnreachable(!!result && !blocked && (result === "offline" || isServerErrorCode(result)));
  };

  return (
    <form className={styles.cloudForm} onSubmit={(e) => void submit(createFirst ? "signup" : "login", e)} noValidate>
      <p className={styles.recordsNote}>{note}</p>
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
          {t(lang, error)}
        </p>
      )}
      {createFirst ? (
        <>
          <button type="submit" className={styles.primaryBtn} disabled={busy}>
            {t(lang, "cloud.create")}
          </button>
          <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => void submit("login")}>
            {t(lang, "cloud.signIn")}
          </button>
        </>
      ) : (
        <>
          <button type="submit" className={styles.primaryBtn} disabled={busy}>
            {t(lang, "cloud.signIn")}
          </button>
          {allowCreate && (
            <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => void submit("signup")}>
              {t(lang, "cloud.create")}
            </button>
          )}
        </>
      )}
      {onContinueHere && unreachable && (
        <>
          <p className={styles.recordsNote}>{t(lang, "cloud.unreachableNote")}</p>
          <button type="button" className={styles.ghostBtn} disabled={busy} onClick={onContinueHere}>
            {t(lang, "cloud.continueHere")}
          </button>
        </>
      )}
      {onCancel && (
        <button type="button" className={styles.ghostBtn} disabled={busy} onClick={onCancel}>
          {t(lang, "cloud.cancel")}
        </button>
      )}
    </form>
  );
}
