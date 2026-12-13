import type { NextRequest } from "next/server";
import { admitCloud, clearSessionCookies, currentSession, userClient } from "@/lib/server/cloud";
import { apiJson } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Signs out: ends the session at Supabase (best effort) and clears the cookies. The phone keeps its records. */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  try {
    const session = await currentSession(request, admitted.config);
    if (session) await userClient(admitted.config, session.accessToken).auth.admin.signOut(session.accessToken, "local");
  } catch {
    // The cookies are cleared either way.
  }
  return clearSessionCookies(apiJson({ ok: true }));
}
