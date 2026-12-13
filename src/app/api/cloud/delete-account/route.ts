import type { NextRequest } from "next/server";
import { z } from "zod";
import { admitCloud, clearSessionCookies, currentSession, signedOut, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";
import { removeAllMedia } from "@/lib/server/media";

export const dynamic = "force-dynamic";

/** The phone must say it on purpose: a stray request cannot delete an account. */
const Body = z.object({ confirm: z.literal("delete my account") });

/**
 * Deletes the signed-in account and the family's whole backup (records,
 * photos, recordings, the consent record). This is how a family withdraws its
 * consent. Body: { confirm: "delete my account" }. Returns { ok: true }.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    if (!Body.safeParse(await readJson(request, 256)).success) return apiError("bad_request");
    const session = await currentSession(request, admitted.config);
    if (!session) return signedOut();
    const db = userClient(admitted.config, session.accessToken);
    // Photos and recordings first: the database cannot remove stored files itself.
    const family = await db.rpc("ensure_family");
    if (family.error) return apiError("upstream_error");
    await removeAllMedia(db, family.data as string);
    const deleted = await db.rpc("delete_my_account");
    if (deleted.error) return apiError("upstream_error");
    return clearSessionCookies(apiJson({ ok: true }));
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] delete account failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
