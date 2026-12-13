import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { looksLike, MAX_MEDIA_BYTES, MediaKeySchema, mediaTypeFor } from "@/lib/cloud/media";
import { admitCloud, currentSession, familyFor, setSessionCookies, signedOut, userClient } from "@/lib/server/cloud";
import { apiError, readJson, TooLargeError } from "@/lib/server/http";
import { BUCKET, objectPath } from "@/lib/server/media";

export const dynamic = "force-dynamic";

const Body = z.object({ key: MediaKeySchema });

/** Body: { key }. Returns one photo or recording from the family's backup, as raw bytes. */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    const body = Body.safeParse(await readJson(request, 512));
    if (!body.success) return apiError("bad_request");
    const session = await currentSession(request, admitted.config);
    if (!session) return signedOut();
    const db = userClient(admitted.config, session.accessToken);
    const family = await familyFor(db);
    if ("refused" in family) return family.refused;
    const { data, error } = await db.storage.from(BUCKET).download(objectPath(family.familyId, body.data.key));
    if (error || !data) return apiError("upstream_error");
    const bytes = new Uint8Array(await data.arrayBuffer());
    const type = mediaTypeFor(body.data.key);
    if (bytes.byteLength > MAX_MEDIA_BYTES || !looksLike(type, bytes)) return apiError("upstream_error");
    const response = new NextResponse(bytes, {
      headers: { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
    return session.renewed ? setSessionCookies(response, session.renewed) : response;
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] media get failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
