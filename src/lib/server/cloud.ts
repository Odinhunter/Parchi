import "server-only";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { BASE_PATH } from "@/lib/base-path";
import type { ServerErrorCode } from "@/lib/api-errors";
import { NOTICE_VERSION } from "@/lib/cloud/protocol";
import type { MediaType } from "@/lib/cloud/media";
import { readCloudConfig, type CloudConfig } from "./config";
import { createGuard } from "./guard";
import { apiError } from "./http";

/**
 * Cloud backup on the server. Only the publishable key is used, always
 * together with the signed-in user's own token, so the database's row rules
 * decide what each request may read or write. There is no key here that could
 * get round them.
 *
 * The user's tokens live in httpOnly cookies scoped to /api/cloud: page
 * scripts cannot read them, and no other route (or other app on the same
 * domain) receives them.
 */

const ACCESS = "__Secure-parchi-at";
const REFRESH = "__Secure-parchi-rt";
const COOKIE_PATH = `${BASE_PATH}/api/cloud`;
const SESSION_DAYS = 30;
/** Refresh only when the access token has less than this left, so two requests rarely both refresh. */
const REFRESH_MARGIN_S = 60;

// Its own limits, separate from the Sarvam budget: a family's sync is cheap,
// and mentors on one venue Wi-Fi share one address.
const cloudGuard = createGuard({
  // Photos and recordings go one per request, so a new phone fetching a
  // family's files makes many in a row.
  RATE_LIMIT_PER_MINUTE: "300",
  GLOBAL_RATE_LIMIT_PER_MINUTE: "2000",
  DAILY_SARVAM_CALL_LIMIT: String(Number.MAX_SAFE_INTEGER),
});

// Password reset sends email and checks codes: much tighter limits, so it
// cannot be used to flood someone's inbox or guess a code.
const resetGuard = createGuard({
  RATE_LIMIT_PER_MINUTE: "5",
  GLOBAL_RATE_LIMIT_PER_MINUTE: "60",
  DAILY_SARVAM_CALL_LIMIT: String(Number.MAX_SAFE_INTEGER),
});

/** The extra limit on password-reset requests: null when allowed, else the response. */
export function admitReset(request: NextRequest): NextResponse | null {
  const admitted = resetGuard.admit(request, 0);
  return admitted.ok ? null : apiError("rate_limited", { "Retry-After": "60" });
}

function client(config: CloudConfig, accessToken?: string): SupabaseClient {
  return createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : undefined,
  });
}

export const anonClient = (config: CloudConfig) => client(config);
export const userClient = (config: CloudConfig, accessToken: string) => client(config, accessToken);

/**
 * The checks every cloud request passes before anything else: cloud is set up,
 * the request is JSON from our own page (a form on another site cannot send
 * JSON without asking first, and browsers mark cross-site requests), and the
 * per-minute limits.
 */
export function admitCloud(request: NextRequest, accept: "json" | MediaType = "json"): { config: CloudConfig } | { refused: NextResponse } {
  const config = readCloudConfig();
  if (!config) return { refused: apiError("cloud_off") };
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  // A photo or recording must say exactly what it is. Like JSON, these types
  // cannot be sent by a form on another site without the browser asking first.
  const typeOk = accept === "json" ? contentType.startsWith("application/json") : contentType === accept;
  if (!typeOk) return { refused: apiError("bad_request") };
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return { refused: apiError("forbidden") };
  if (site === null) {
    // Older browsers: fall back to comparing the Origin with the host it was sent to.
    const origin = request.headers.get("origin");
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (origin && host) {
      try {
        if (new URL(origin).host !== host) return { refused: apiError("forbidden") };
      } catch {
        return { refused: apiError("forbidden") };
      }
    }
  }
  const admitted = cloudGuard.admit(request, 0);
  if (!admitted.ok) return { refused: apiError(admitted.reason === "forbidden" ? "forbidden" : "rate_limited", { "Retry-After": "60" }) };
  return { config };
}

/** Reads a token's claims without checking it; Supabase checks it on every call. Only used for expiry and email. */
export function tokenClaims(token: string): { exp: number | null; email: string | null } {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
    return {
      exp: typeof payload.exp === "number" ? payload.exp : null,
      email: typeof payload.email === "string" ? payload.email : null,
    };
  } catch {
    return { exp: null, email: null };
  }
}

export interface CurrentSession {
  accessToken: string;
  email: string | null;
  /** A new session from a refresh, to be written back to the cookies. */
  renewed: Session | null;
}

/**
 * The signed-in user's session from the cookies, refreshed if it is about to
 * run out. Null when signed out or the refresh was refused (the caller then
 * clears the cookies). Throws when Supabase can't be reached.
 */
export async function currentSession(request: NextRequest, config: CloudConfig, now = Date.now()): Promise<CurrentSession | null> {
  const access = request.cookies.get(ACCESS)?.value ?? null;
  const refresh = request.cookies.get(REFRESH)?.value ?? null;
  if (!refresh) return null;
  if (access) {
    const { exp, email } = tokenClaims(access);
    if (exp !== null && exp - now / 1000 > REFRESH_MARGIN_S) return { accessToken: access, email, renewed: null };
  }
  const { data, error } = await anonClient(config).auth.refreshSession({ refresh_token: refresh });
  // Supabase down or unreachable is not a sign-out: throw (the route answers
  // "upstream_error") and keep the cookies, so phones stay signed in through
  // an outage and the records stay open. Only a refused token signs out.
  if (error && (!error.status || error.status >= 500)) throw new Error("auth unavailable");
  if (error || !data.session) return null;
  return { accessToken: data.session.access_token, email: data.session.user.email ?? null, renewed: data.session };
}

const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "strict" as const,
  path: COOKIE_PATH,
};

export function setSessionCookies(response: NextResponse, session: Session): NextResponse {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  response.cookies.set(ACCESS, session.access_token, { ...cookieOptions, maxAge });
  response.cookies.set(REFRESH, session.refresh_token, { ...cookieOptions, maxAge });
  return response;
}

export function clearSessionCookies(response: NextResponse): NextResponse {
  response.cookies.set(ACCESS, "", { ...cookieOptions, maxAge: 0 });
  response.cookies.set(REFRESH, "", { ...cookieOptions, maxAge: 0 });
  return response;
}

/** A refused or expired session: the error, with the cookies cleared so the phone shows "signed out". */
export function signedOut(): NextResponse {
  return clearSessionCookies(apiError("signed_out"));
}

/** Maps a Supabase auth error to one of our short codes; never passes its message on. */
export function authErrorCode(error: { code?: string; status?: number } | null): ServerErrorCode {
  const code = error?.code ?? "";
  if (code === "invalid_credentials") return "bad_login";
  if (code === "user_already_exists" || code === "email_exists") return "email_taken";
  if (code === "weak_password") return "weak_password";
  if (code === "over_request_rate_limit" || code === "over_email_send_rate_limit" || error?.status === 429) return "rate_limited";
  return "upstream_error";
}

/**
 * The signed-in user's family, once they agreed to the current privacy notice.
 * Otherwise the response to send (signed out, consent needed, or an error).
 */
export async function familyFor(db: SupabaseClient): Promise<{ familyId: string } | { refused: NextResponse }> {
  const start = await db.rpc("sync_start", { p_version: NOTICE_VERSION });
  if (start.error) return { refused: start.error.code === "42501" || start.error.code === "PGRST301" ? signedOut() : apiError("upstream_error") };
  const row = (start.data as Array<{ family_id: string; consented: boolean }> | null)?.[0];
  if (!row) return { refused: apiError("upstream_error") };
  // Nothing is saved or sent back until the account agreed to the current
  // privacy notice. The session stays: the phone asks, then sends the agreement.
  if (!row.consented) return { refused: apiError("consent_needed") };
  return { familyId: row.family_id };
}
