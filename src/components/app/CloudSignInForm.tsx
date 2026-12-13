"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { t } from "@/i18n";
import type { StringKey } from "@/i18n/en";
import { isServerErrorCode, type ApiErrorCode } from "@/lib/api-errors";
import { cloudFeatures, requestResetCode, type SignInMode } from "@/lib/client/cloud";
import { NOTICE_VERSION, type Consent } from "@/lib/cloud/protocol";
import type { LanguageCode } from "@/lib/languages";
import { PRIVACY_CONTACT } from "@/lib/privacy";
import styles from "./app.module.css";

export function cloudErrorKey(code: ApiErrorCode): StringKey {
  if (code === "bad_login") return "cloud.err.badLogin";
  if (code === "email_taken") return "cloud.err.emailTaken";
  if (code === "weak_password" || code === "bad_request") return "cloud.err.weakPassword";
  if (code === "offline") return "cloud.err.offline";
  if (code === "rate_limited") return "cloud.err.busy";
  if (code === "consent_needed") return "cloud.err.consentNeeded";
  if (code === "bad_code") return "cloud.err.badCode";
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
  /** Returns an error code, or null when signed in. `consent` is set when both boxes are ticked. */
  onSubmit: (mode: SignInMode, email: string, password: string, consent: Consent | null, resetCode?: string) => Promise<ApiErrorCode | StringKey | null>;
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
  // The privacy notice shows wherever an account can be created, and when the server says this account has not agreed yet.
  const [askConsent, setAskConsent] = useState(false);
  const [agree, setAgree] = useState(false);
  const [permission, setPermission] = useState(false);
  // Forgot password: ask for a code by email, then type it with a new password.
  const resetOn = usePasswordReset();
  const [stage, setStage] = useState<"signIn" | "resetEmail" | "resetCode">("signIn");
  const [code, setCode] = useState("");
  const showConsent = (allowCreate && stage === "signIn") || askConsent;
  const consent: Consent | null = showConsent && agree && permission ? { version: NOTICE_VERSION, familyPermission: true } : null;

  const showResult = (result: ApiErrorCode | StringKey | null) => {
    if (result === "consent_needed") setAskConsent(true);
    setError(result ? (result.startsWith("cloud.") ? (result as StringKey) : cloudErrorKey(result as ApiErrorCode)) : null);
    const blocked =
      result === "bad_login" || result === "email_taken" || result === "weak_password" || result === "bad_request" || result === "rate_limited" || result === "bad_code" || result === "consent_needed";
    setUnreachable(!!result && !blocked && (result === "offline" || isServerErrorCode(result)));
  };

  const submit = async (mode: SignInMode, e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!email.includes("@")) return setError("cloud.err.badLogin");
    if (mode === "reset" && !/^\d{6,10}$/.test(code.trim())) return setError("cloud.err.badCode");
    if (password.length < 8) return setError("cloud.err.weakPassword");
    if (mode === "signup" && !consent) return setError("cloud.err.consent");
    setBusy(true);
    setError(null);
    const result = await onSubmit(mode, email.trim(), password, consent, mode === "reset" ? code.trim() : undefined);
    setBusy(false);
    showResult(result);
    // The new password is set, but the account has not agreed to the notice:
    // the code is used up, so carry on as a sign-in with the new password.
    if (mode === "reset" && result === "consent_needed") {
      setStage("signIn");
      setCode("");
    }
  };

  const sendCode = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (!email.includes("@")) return setError("cloud.err.badLogin");
    setBusy(true);
    setError(null);
    const result = await requestResetCode(email.trim());
    setBusy(false);
    showResult(result);
    if (!result) {
      setPassword("");
      setStage("resetCode");
    }
  };

  const backToSignIn = () => {
    setStage("signIn");
    setError(null);
    setCode("");
  };

  const emailField = (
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
  );
  const passwordField = (
    <label className={styles.cloudField} htmlFor={`${id}-password`}>
      <span className={styles.cloudLabel}>{t(lang, stage === "resetCode" ? "reset.newPassword" : "cloud.password")}</span>
      <input
        id={`${id}-password`}
        className={styles.cloudInput}
        type="password"
        autoComplete={stage === "resetCode" ? "new-password" : "current-password"}
        maxLength={72}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
    </label>
  );
  const consentBlock = showConsent && (
    <ConsentNotice lang={lang} agree={agree} permission={permission} onAgree={setAgree} onPermission={setPermission} />
  );
  const errorLine = error && (
    <p className={styles.cloudError} role="alert">
      {t(lang, error)}
    </p>
  );
  const continueHere = onContinueHere && unreachable && (
    <>
      <p className={styles.recordsNote}>{t(lang, "cloud.unreachableNote")}</p>
      <button type="button" className={styles.ghostBtn} disabled={busy} onClick={onContinueHere}>
        {t(lang, "cloud.continueHere")}
      </button>
    </>
  );

  if (stage === "resetEmail") {
    return (
      <form className={styles.cloudForm} onSubmit={(e) => void sendCode(e)} noValidate>
        <p className={styles.recordsNote}>{t(lang, "reset.note")}</p>
        {emailField}
        {errorLine}
        <button type="submit" className={styles.primaryBtn} disabled={busy}>
          {t(lang, "reset.send")}
        </button>
        <button type="button" className={styles.ghostBtn} disabled={busy} onClick={backToSignIn}>
          {t(lang, "cloud.cancel")}
        </button>
      </form>
    );
  }

  if (stage === "resetCode") {
    return (
      <form className={styles.cloudForm} onSubmit={(e) => void submit("reset", e)} noValidate>
        <p className={styles.cloudStatus} role="status">
          {t(lang, "reset.sent", { email: email.trim() })}
        </p>
        <label className={styles.cloudField} htmlFor={`${id}-code`}>
          <span className={styles.cloudLabel}>{t(lang, "reset.code")}</span>
          <input
            id={`${id}-code`}
            className={styles.cloudInput}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          />
        </label>
        {passwordField}
        {consentBlock}
        {errorLine}
        <button type="submit" className={styles.primaryBtn} disabled={busy}>
          {t(lang, "reset.save")}
        </button>
        <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => void sendCode()}>
          {t(lang, "reset.resend")}
        </button>
        <button type="button" className={styles.ghostBtn} disabled={busy} onClick={backToSignIn}>
          {t(lang, "cloud.cancel")}
        </button>
      </form>
    );
  }

  return (
    <form className={styles.cloudForm} onSubmit={(e) => void submit(createFirst ? "signup" : "login", e)} noValidate>
      <p className={styles.recordsNote}>{note}</p>
      {emailField}
      {passwordField}
      {consentBlock}
      {errorLine}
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
      {resetOn && (
        <button
          type="button"
          className={styles.ghostBtn}
          disabled={busy}
          onClick={() => {
            setStage("resetEmail");
            setError(null);
          }}
        >
          {t(lang, "cloud.forgot")}
        </button>
      )}
      {continueHere}
      {onCancel && (
        <button type="button" className={styles.ghostBtn} disabled={busy} onClick={onCancel}>
          {t(lang, "cloud.cancel")}
        </button>
      )}
    </form>
  );
}

/** Whether this server can email password-reset codes (asked once per form). */
function usePasswordReset(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void cloudFeatures().then((f) => {
      if (!cancelled) setOn(f.passwordReset);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return on;
}

/**
 * The privacy notice (DPDP Act 2023, section 5; Rules 2025, rule 3): what is
 * kept, why, where, for how long, and how to withdraw or complain. The two
 * boxes start unticked; an account is created only when both are ticked.
 */
export function ConsentNotice({
  lang,
  agree,
  permission,
  onAgree,
  onPermission,
}: {
  lang: LanguageCode;
  agree: boolean;
  permission: boolean;
  onAgree: (v: boolean) => void;
  onPermission: (v: boolean) => void;
}) {
  const id = useId();
  return (
    <section className={styles.consent} aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className={styles.consentTitle}>
        {t(lang, "consent.title")}
      </h3>
      <ul className={styles.consentList}>
        <li>{t(lang, "consent.what")}</li>
        <li>{t(lang, "consent.why")}</li>
        <li>{t(lang, "consent.where")}</li>
        <li>{t(lang, "consent.howLong")}</li>
        <li>{t(lang, "consent.rights", { contact: PRIVACY_CONTACT })}</li>
      </ul>
      <label className={styles.consentCheck}>
        <input type="checkbox" checked={agree} onChange={(e) => onAgree(e.target.checked)} />
        <span>{t(lang, "consent.agree")}</span>
      </label>
      <label className={styles.consentCheck}>
        <input type="checkbox" checked={permission} onChange={(e) => onPermission(e.target.checked)} />
        <span>{t(lang, "consent.family")}</span>
      </label>
    </section>
  );
}
