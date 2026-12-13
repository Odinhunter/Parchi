import type { NextRequest } from "next/server";
import { LoginSchema, NOTICE_VERSION } from "@/lib/cloud/protocol";
import { admitCloud, anonClient, authErrorCode, setSessionCookies, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * Body: { email, password, consent? }. Signs in and sets the session cookies.
 * Returns { email }. An account that has not agreed to the current privacy
 * notice gets "consent_needed" (and no cookies) until the agreement is sent
 * with the sign-in.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    const body = LoginSchema.safeParse(await readJson(request, 2048));
    if (!body.success) return apiError("bad_request");
    const { email, password, consent } = body.data;
    const { data, error } = await anonClient(admitted.config).auth.signInWithPassword({ email, password });
    if (error || !data.session) return apiError(authErrorCode(error));
    const db = userClient(admitted.config, data.session.access_token);
    if (consent) {
      const agreed = await db.rpc("record_consent", { p_version: consent.version });
      if (agreed.error) return apiError("upstream_error");
    } else {
      const has = await db.rpc("has_consent", { p_version: NOTICE_VERSION });
      if (has.error) return apiError("upstream_error");
      if (has.data !== true) {
        await db.auth.admin.signOut(data.session.access_token, "local").catch(() => undefined);
        return apiError("consent_needed");
      }
    }
    return setSessionCookies(apiJson({ email: data.session.user.email ?? email }), data.session);
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] login failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
