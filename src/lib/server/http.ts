import "server-only";
import { NextResponse } from "next/server";

import type { ServerErrorCode } from "@/lib/api-errors";

/**
 * Responses never include upstream error bodies, stack traces or the API key.
 * The codes the browser understands are listed in src/lib/api-errors.ts.
 */
const STATUS: Record<ServerErrorCode, number> = {
  key_not_set: 503,
  forbidden: 403,
  bad_request: 400,
  too_large: 413,
  rate_limited: 429,
  budget_exhausted: 429,
  upstream_error: 502,
  upstream_quota: 502,
  timeout: 504,
  cloud_off: 404,
  signed_out: 401,
  bad_login: 401,
  email_taken: 409,
  weak_password: 400,
  too_many_deletes: 409,
  consent_needed: 403,
  bad_code: 401,
};

const NO_STORE = { "Cache-Control": "no-store" };

export function apiError(code: ServerErrorCode, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: code }, { status: STATUS[code], headers: { ...NO_STORE, ...headers } });
}

export function apiJson(body: unknown) {
  return NextResponse.json(body, { headers: NO_STORE });
}

export class TooLargeError extends Error {}

/**
 * Reads a request body but stops as soon as it passes `maxBytes`, so a huge or
 * endless upload cannot exhaust memory.
 */
export async function readBody(request: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new TooLargeError();
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new TooLargeError();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** Reads and parses a small JSON body. Returns undefined if it is not valid JSON. */
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) return undefined;
  const bytes = await readBody(request, maxBytes);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}
