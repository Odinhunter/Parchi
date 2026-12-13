import type { NextRequest } from "next/server";
import { ResetStartSchema } from "@/lib/cloud/protocol";
import { admitCloud, admitReset, anonClient } from "@/lib/server/cloud";
import { isPasswordResetEnabled } from "@/lib/server/config";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * Body: { email }. Asks Supabase to email a 6-digit code for a new password.
 * Answers { ok: true } whether or not the email has an account, so nobody can
 * use it to find out who uses Parchi.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  if (!isPasswordResetEnabled()) return apiError("cloud_off");
  const limited = admitReset(request);
  if (limited) return limited;
  try {
    const body = ResetStartSchema.safeParse(await readJson(request, 512));
    if (!body.success) return apiError("bad_request");
    const { error } = await anonClient(admitted.config).auth.resetPasswordForEmail(body.data.email);
    // Supabase answers the same for unknown emails; only its own failures are passed on.
    if (error && (error.status === 429 || error.code === "over_email_send_rate_limit")) return apiError("rate_limited", { "Retry-After": "60" });
    if (error && (!error.status || error.status >= 500)) return apiError("upstream_error");
    return apiJson({ ok: true });
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] reset start failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
