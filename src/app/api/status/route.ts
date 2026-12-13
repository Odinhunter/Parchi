import { NextResponse } from "next/server";
import { isPasswordResetEnabled, isSarvamConfigured, readCloudConfig } from "@/lib/server/config";

// Tells the app whether live AI and cloud backup are available. It reports
// only true or false, never a key or any part of one.
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(
    { sarvam: isSarvamConfigured(), cloud: readCloudConfig() !== null, passwordReset: isPasswordResetEnabled() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
