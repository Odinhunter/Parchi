import type { NextRequest } from "next/server";
import { CredentialsSchema } from "@/lib/cloud/protocol";
import { admitCloud, anonClient, authErrorCode, setSessionCookies } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Body: { email, password }. Signs in and sets the session cookies. Returns { email }. */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    const body = CredentialsSchema.safeParse(await readJson(request, 2048));
    if (!body.success) return apiError("bad_request");
    const { data, error } = await anonClient(admitted.config).auth.signInWithPassword(body.data);
    if (error || !data.session) return apiError(authErrorCode(error));
    return setSessionCookies(apiJson({ email: data.session.user.email ?? body.data.email }), data.session);
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] login failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
