import type { NextRequest } from "next/server";
import { looksLike, MAX_MEDIA_BYTES, MediaKeySchema, mediaTypeFor } from "@/lib/cloud/media";
import { admitCloud, currentSession, familyFor, setSessionCookies, signedOut, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readBody, TooLargeError } from "@/lib/server/http";
import { BUCKET, objectPath } from "@/lib/server/media";

export const dynamic = "force-dynamic";

/**
 * Saves one photo or recording in the family's backup.
 * ?key=<media key>; body: the raw file, with Content-Type image/jpeg or
 * audio/wav to match the key. Returns { ok: true }.
 */
export async function POST(request: NextRequest) {
  const key = MediaKeySchema.safeParse(request.nextUrl.searchParams.get("key"));
  if (!key.success) return apiError("bad_request");
  const type = mediaTypeFor(key.data);
  const admitted = admitCloud(request, type);
  if ("refused" in admitted) return admitted.refused;
  try {
    const bytes = await readBody(request, MAX_MEDIA_BYTES);
    if (!looksLike(type, bytes)) return apiError("bad_request");
    const session = await currentSession(request, admitted.config);
    if (!session) return signedOut();
    const db = userClient(admitted.config, session.accessToken);
    const family = await familyFor(db);
    if ("refused" in family) return family.refused;
    const { error } = await db.storage.from(BUCKET).upload(objectPath(family.familyId, key.data), bytes, { contentType: type, upsert: true });
    if (error) return apiError("upstream_error");
    const response = apiJson({ ok: true });
    return session.renewed ? setSessionCookies(response, session.renewed) : response;
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] media put failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
