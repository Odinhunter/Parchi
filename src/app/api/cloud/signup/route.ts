import type { NextRequest } from "next/server";
import { SignupSchema } from "@/lib/cloud/protocol";
import { admitCloud, anonClient, authErrorCode, setSessionCookies, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * Body: { email, password, consent: { version, familyPermission: true } }.
 * Creates the account and its family, records the agreement to the privacy
 * notice, signs in and sets the session cookies. Returns { email }.
 * Without the agreement nothing is created.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    const body = SignupSchema.safeParse(await readJson(request, 2048));
    if (!body.success) return apiError("bad_request");
    const { email, password, consent } = body.data;
    const { data, error } = await anonClient(admitted.config).auth.signUp({ email, password });
    if (error) return apiError(authErrorCode(error));
    // No session means the project still asks people to confirm their email, or the email is already taken.
    if (!data.session) return apiError(data.user && (data.user.identities?.length ?? 0) === 0 ? "email_taken" : "upstream_error");
    const db = userClient(admitted.config, data.session.access_token);
    const family = await db.rpc("ensure_family");
    if (family.error) return apiError("upstream_error");
    // If this fails the account exists without an agreement: signing in asks for it again.
    const agreed = await db.rpc("record_consent", { p_version: consent.version });
    if (agreed.error) return apiError("upstream_error");
    return setSessionCookies(apiJson({ email: data.session.user.email ?? email }), data.session);
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] signup failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
