import "server-only";

/**
 * Server-side settings, read from the environment at request time (not at
 * build time), so the same Docker image works with or without keys.
 * Importing this file from browser code fails the build ("server-only").
 */

// Sarvam keys are opaque strings. We only check that one looks plausible
// (printable, no spaces, sensible length), so an empty value, a placeholder or
// a pasted sentence is treated as "not set".
const KEY_PATTERN = /^[\x21-\x7E]{16,512}$/;
type SarvamEnv = Readonly<Record<string, string | undefined>>;

const PLACEHOLDERS = new Set(["your-sarvam-api-key", "changeme", "xxx"]);

export function readSarvamKey(env: SarvamEnv = process.env): string | null {
  const raw = env.SARVAM_API_KEY?.trim();
  if (!raw || PLACEHOLDERS.has(raw.toLowerCase()) || !KEY_PATTERN.test(raw)) {
    return null;
  }
  return raw;
}

export function isSarvamConfigured(env: SarvamEnv = process.env): boolean {
  return readSarvamKey(env) !== null;
}

/**
 * Cloud backup (Supabase). Both values are needed; the key is the project's
 * publishable ("anon") key, which can do nothing on its own: every read and
 * write also needs a signed-in user's token, and the database's row rules
 * decide what that user may touch. CLOUD_ENABLED=false switches it off.
 */
export interface CloudConfig {
  url: string;
  key: string;
}

export function readCloudConfig(env: SarvamEnv = process.env): CloudConfig | null {
  if (env.CLOUD_ENABLED?.trim().toLowerCase() === "false") return null;
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key || !KEY_PATTERN.test(key) || PLACEHOLDERS.has(key.toLowerCase())) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1") return null;
  } catch {
    return null;
  }
  return { url, key };
}

/**
 * Password reset sends a 6-digit code by email, which needs an email sender
 * (custom SMTP) set up in the Supabase project: its built-in sender only
 * mails the project's own team. Switched on with CLOUD_RESET_ENABLED=true once
 * that is done, so the app never offers a code that cannot arrive.
 */
export function isPasswordResetEnabled(env: SarvamEnv = process.env): boolean {
  return readCloudConfig(env) !== null && env.CLOUD_RESET_ENABLED?.trim().toLowerCase() === "true";
}
