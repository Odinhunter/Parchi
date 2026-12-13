import type { NextRequest } from "next/server";
import { admitCloud, currentSession, familyFor, setSessionCookies, signedOut, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";
import { listFamilyMedia } from "@/lib/server/media";

export const dynamic = "force-dynamic";

/** Body: {}. Returns { files: [{ key, size }] }: every photo and recording in the family's backup. */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    await readJson(request, 64);
    const session = await currentSession(request, admitted.config);
    if (!session) return signedOut();
    const db = userClient(admitted.config, session.accessToken);
    const family = await familyFor(db);
    if ("refused" in family) return family.refused;
    const files = await listFamilyMedia(db, family.familyId);
    const response = apiJson({ files });
    return session.renewed ? setSessionCookies(response, session.renewed) : response;
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] media list failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
