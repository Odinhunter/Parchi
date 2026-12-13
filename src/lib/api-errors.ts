/**
 * Error codes our API routes return, shared by the server and the browser so
 * the two lists cannot drift apart. "offline" is the browser's own: the
 * request never reached the server.
 */
export const SERVER_ERROR_CODES = [
  "key_not_set",
  "forbidden",
  "bad_request",
  "too_large",
  "rate_limited",
  "budget_exhausted",
  "upstream_error",
  "upstream_quota",
  "timeout",
  // Cloud backup
  "cloud_off",
  "signed_out",
  "bad_login",
  "email_taken",
  "weak_password",
  "too_many_deletes",
  "consent_needed",
  "bad_code",
] as const;

export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];
export type ApiErrorCode = ServerErrorCode | "offline";

export function isServerErrorCode(value: unknown): value is ServerErrorCode {
  return typeof value === "string" && (SERVER_ERROR_CODES as readonly string[]).includes(value);
}
