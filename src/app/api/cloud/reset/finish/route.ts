import type { NextRequest } from "next/server";
import { NOTICE_VERSION, ResetFinishSchema } from "@/lib/cloud/protocol";
import { admitCloud, admitReset, anonClient, authErrorCode, setSessionCookies } from "@/lib/server/cloud";
import { isPasswordResetEnabled } from "@/lib/server/config";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * Body: { email, code, password, consent? }. Checks the emailed code, sets the
 * new password and signs in (session cookies). Returns { email }.
 * An account that has not agreed to the current privacy notice gets the new
 * password but "consent_needed" and no cookies, as when signing in.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  if (!isPasswordResetEnabled()) return apiError("cloud_off");
  const limited = admitReset(request);
  if (limited) return limited;
  try {
    const body = ResetFinishSchema.safeParse(await readJson(request, 2048));
    if (!body.success) return apiError("bad_request");
    const { email, code, password, consent } = body.data;
    // One client for the whole exchange: it holds the session the code opens.
    const auth = anonClient(admitted.config);
    const verified = await auth.auth.verifyOtp({ email, token: code, type: "recovery" });
    if (verified.error || !verified.data.session) {
      const status = verified.error?.status;
      return apiError(status && status >= 500 ? "upstream_error" : status === 429 ? "rate_limited" : "bad_code");
    }
    const updated = await auth.auth.updateUser({ password });
    if (updated.error) return apiError(updated.error.code === "same_password" ? "weak_password" : authErrorCode(updated.error));
    const session = verified.data.session;
    if (consent) {
      const agreed = await auth.rpc("record_consent", { p_version: consent.version });
      if (agreed.error) return apiError("upstream_error");
    } else {
      const has = await auth.rpc("has_consent", { p_version: NOTICE_VERSION });
      if (has.error) return apiError("upstream_error");
      if (has.data !== true) return apiError("consent_needed");
    }
    return setSessionCookies(apiJson({ email: session.user.email ?? email }), session);
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] reset finish failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
