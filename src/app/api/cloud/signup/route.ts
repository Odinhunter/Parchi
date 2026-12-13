import type { NextRequest } from "next/server";
import { CredentialsSchema } from "@/lib/cloud/protocol";
import { admitCloud, anonClient, authErrorCode, setSessionCookies, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * Body: { email, password }. Creates the account and its family, signs in
 * and sets the session cookies. Returns { email }.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    const body = CredentialsSchema.safeParse(await readJson(request, 2048));
    if (!body.success) return apiError("bad_request");
    const { data, error } = await anonClient(admitted.config).auth.signUp(body.data);
    if (error) return apiError(authErrorCode(error));
    // No session means the project still asks people to confirm their email, or the email is already taken.
    if (!data.session) return apiError(data.user && (data.user.identities?.length ?? 0) === 0 ? "email_taken" : "upstream_error");
    const family = await userClient(admitted.config, data.session.access_token).rpc("ensure_family");
    if (family.error) return apiError("upstream_error");
    return setSessionCookies(apiJson({ email: data.session.user.email ?? body.data.email }), data.session);
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] signup failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
