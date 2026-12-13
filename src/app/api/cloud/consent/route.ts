import type { NextRequest } from "next/server";
import { z } from "zod";
import { NOTICE_VERSION } from "@/lib/cloud/protocol";
import { admitCloud, currentSession, setSessionCookies, signedOut, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

const Body = z.object({ consent: z.object({ version: z.literal(NOTICE_VERSION), familyPermission: z.literal(true) }) });

/**
 * Body: { consent: { version, familyPermission: true } }. Records that the
 * signed-in account agreed to the current privacy notice, for a family that
 * was already signed in when the notice arrived. Returns { ok: true }.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    const body = Body.safeParse(await readJson(request, 512));
    if (!body.success) return apiError("bad_request");
    const session = await currentSession(request, admitted.config);
    if (!session) return signedOut();
    const agreed = await userClient(admitted.config, session.accessToken).rpc("record_consent", { p_version: body.data.consent.version });
    if (agreed.error) return apiError("upstream_error");
    const response = apiJson({ ok: true });
    return session.renewed ? setSessionCookies(response, session.renewed) : response;
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] consent failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
