import type { LanguageCode } from "@/lib/languages";
import { BackgroundItemSchema, FAMILY_RELATIONS, QuickSchema, REACTIONS, SinceSchema, TREATMENTS, type BackgroundItem, type ItemTopic, type Quick } from "@/lib/background/schema";
import { REVIEW_INTENTS, type ReviewIntent, type ReviewListItem, type ReviewPatch } from "@/lib/background/review";
import { z } from "zod";
import { PaperReadingSchema, type PaperReading } from "@/lib/papers/schema";
import { PlanSchema, type Plan } from "@/lib/plan";
import { cacheSpeech, getCachedSpeech } from "./db";

/** Calls to our own server. The browser never talks to Sarvam directly. */

import { isServerErrorCode, type ApiErrorCode } from "@/lib/api-errors";
import { withBase } from "@/lib/base-path";

export type { ApiErrorCode };

export class ApiError extends Error {
  constructor(public readonly code: ApiErrorCode) {
    super(code);
  }
}

async function request(url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(withBase(url), { ...init, cache: "no-store", credentials: "same-origin" });
  } catch {
    throw new ApiError("offline");
  }
  if (!res.ok) {
    let code: ApiErrorCode = "upstream_error";
    try {
      const body = (await res.json()) as { error?: unknown };
      if (isServerErrorCode(body.error)) code = body.error;
    } catch {
      // keep the generic code
    }
    throw new ApiError(code);
  }
  return res;
}

export async function fetchLiveAvailable(): Promise<boolean> {
  try {
    const res = await request("/api/status", { method: "GET" });
    const body = (await res.json()) as { sarvam?: unknown };
    return body.sarvam === true;
  } catch {
    return false;
  }
}

export interface TranscribeResult {
  transcript: string;
  english: string;
}

export async function transcribe(wav: Blob): Promise<TranscribeResult> {
  const res = await request("/api/transcribe", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: wav });
  const body = (await res.json()) as Record<string, unknown>;
  return {
    transcript: typeof body.transcript === "string" ? body.transcript : "",
    english: typeof body.english === "string" ? body.english : "",
  };
}

/**
 * The health-history interview's quick transcription: the words as spoken
 * only (one Sarvam call, with the phone's language as a hint), and a time
 * limit so a slow network never leaves the person waiting.
 */
export async function transcribeAnswer(wav: Blob, language: LanguageCode, timeoutMs = 12_000): Promise<string> {
  const res = await request(`/api/transcribe?lang=${encodeURIComponent(language)}`, {
    method: "POST",
    headers: { "Content-Type": "audio/wav" },
    body: wav,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json()) as Record<string, unknown>;
  return typeof body.transcript === "string" ? body.transcript.trim() : "";
}

export interface TurnResult {
  intent: "answer" | "none" | "unknown" | "declined" | "question" | "urgent" | "unclear" | "stop";
  items: BackgroundItem[];
}

/** Reads one spoken health-history answer; every item comes back checked against the words. */
export async function interviewTurn(
  input: { transcript: string; topic: ItemTopic; language: LanguageCode; by: "self" | "family"; answerer: string | null },
  timeoutMs = 12_000,
): Promise<TurnResult> {
  const res = await request("/api/interview/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json()) as { intent?: unknown; items?: unknown };
  const intents: TurnResult["intent"][] = ["answer", "none", "unknown", "declined", "question", "urgent", "unclear", "stop"];
  if (!intents.includes(body.intent as TurnResult["intent"])) throw new ApiError("upstream_error");
  const items = (Array.isArray(body.items) ? body.items : []).flatMap((i) => {
    const parsed = BackgroundItemSchema.safeParse(i);
    return parsed.success ? [parsed.data] : [];
  });
  return { intent: body.intent as TurnResult["intent"], items };
}

export interface ReviewResult {
  intent: ReviewIntent;
  remove: string[];
  update: ReviewPatch[];
  add: BackgroundItem[];
  quick: Quick;
}

const PatchSchema = z.object({
  id: z.string().max(64),
  since: SinceSchema.optional(),
  when: SinceSchema.optional(),
  treatment: z.array(z.enum(TREATMENTS)).max(4).optional(),
  relations: z.array(z.enum(FAMILY_RELATIONS)).max(6).optional(),
  reaction: z.array(z.enum(REACTIONS)).max(5).optional(),
});

/** One spoken change on the interview's review screen, already checked against the words on the server. */
export async function interviewReview(
  input: { transcript: string; language: LanguageCode; by: "self" | "family"; answerer: string | null; items: ReviewListItem[] },
  timeoutMs = 20_000,
): Promise<ReviewResult> {
  const res = await request("/api/interview/review", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = (await res.json()) as { intent?: unknown; remove?: unknown; update?: unknown; add?: unknown; quick?: unknown };
  if (!(REVIEW_INTENTS as readonly unknown[]).includes(body.intent)) throw new ApiError("upstream_error");
  const ids = new Set(input.items.map((i) => i.id));
  const remove = (Array.isArray(body.remove) ? body.remove : []).filter((id): id is string => typeof id === "string" && ids.has(id));
  const update = (Array.isArray(body.update) ? body.update : []).flatMap((u) => {
    const parsed = PatchSchema.safeParse(u);
    return parsed.success && ids.has(parsed.data.id) ? [parsed.data] : [];
  });
  const add = (Array.isArray(body.add) ? body.add : []).flatMap((i) => {
    const parsed = BackgroundItemSchema.safeParse(i);
    return parsed.success ? [parsed.data] : [];
  });
  const quick = QuickSchema.safeParse(body.quick);
  return { intent: body.intent as ReviewIntent, remove, update, add, quick: quick.success ? quick.data : {} };
}

export async function extract(input: { transcript: string; english: string; language: LanguageCode }) {
  const res = await request("/api/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = (await res.json()) as { plan?: unknown; isConsultation?: unknown };
  const plan = PlanSchema.safeParse(body.plan);
  if (!plan.success) throw new ApiError("upstream_error");
  return { plan: plan.data as Plan, isConsultation: body.isConsultation === true };
}

/** Spoken audio for a sentence, cached on the device so repeats cost nothing. */
export async function speech(text: string, language: LanguageCode): Promise<Blob> {
  const key = `${language}|${text}`;
  const cached = await getCachedSpeech(key);
  if (cached) return cached;
  const res = await request("/api/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language }),
  });
  const blob = await res.blob();
  if (blob.type !== "audio/mpeg" || blob.size === 0) throw new ApiError("upstream_error");
  void cacheSpeech(key, blob);
  return blob;
}

export type Intent = "confirm" | "change" | "reject" | "unclear";

/** Interprets the patient's spoken answer to "Is this right?". */
export async function revise(input: { plan: Plan; reply: string; replyEnglish: string; language: LanguageCode }) {
  const res = await request("/api/revise", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = (await res.json()) as { intent?: unknown; plan?: unknown };
  const plan = PlanSchema.safeParse(body.plan);
  const intents: Intent[] = ["confirm", "change", "reject", "unclear"];
  if (!plan.success || !intents.includes(body.intent as Intent)) throw new ApiError("upstream_error");
  return { intent: body.intent as Intent, plan: plan.data as Plan };
}

export interface PrescriptionReading {
  medicines: Array<{ name: string; strength: string | null; dose: string | null; frequency: string | null; duration: string | null }>;
  diagnosis: string | null;
}

/** Reads the medicines written on a prescription photo (JPEG). */
export async function readPrescription(jpeg: Blob): Promise<PrescriptionReading> {
  const res = await request("/api/read-prescription", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: jpeg });
  const body = (await res.json()) as Partial<PrescriptionReading>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    medicines: (Array.isArray(body.medicines) ? body.medicines : [])
      .map((m) => ({ name: str(m?.name) ?? "", strength: str(m?.strength), dose: str(m?.dose), frequency: str(m?.frequency), duration: str(m?.duration) }))
      .filter((m) => m.name),
    diagnosis: str(body.diagnosis),
  };
}

/** Reads one page of an old paper (a JPEG). The reading is checked again here before it is trusted. */
export async function readPaperPage(jpeg: Blob): Promise<PaperReading> {
  const res = await request("/api/papers/read", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: jpeg, signal: AbortSignal.timeout(58_000) });
  const body = (await res.json()) as { reading?: unknown };
  const parsed = PaperReadingSchema.safeParse(body.reading);
  if (!parsed.success) throw new ApiError("upstream_error");
  return parsed.data;
}
