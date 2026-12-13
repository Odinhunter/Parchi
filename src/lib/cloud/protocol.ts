import { z } from "zod";
import { BackgroundSchema } from "@/lib/background/schema";
import { LANGUAGE_CODES } from "@/lib/languages";
import { PaperSchema } from "@/lib/papers/schema";
import { PersonSchema } from "@/lib/people";
import { DoseSchema, VisitRecordSchema } from "@/lib/records";

/**
 * What the phone and our server send each other for cloud backup. One
 * definition, used on both sides, so they cannot drift apart.
 *
 * Each record travels as the exact object the phone stores (minus photos and
 * recordings, which travel separately: see media.ts), and is checked against the same
 * schema the phone itself uses, in both directions.
 */

export const CLOUD_KINDS = ["person", "visit", "dose", "paper", "history", "settings"] as const;
export type CloudKind = (typeof CLOUD_KINDS)[number];

/** The few settings that follow the family to another phone. */
export const CloudSettingsSchema = z.object({
  language: z.enum(LANGUAGE_CODES).nullable(),
  meals: z.object({
    breakfast: z.number().int().min(0).max(1439),
    lunch: z.number().int().min(0).max(1439),
    dinner: z.number().int().min(0).max(1439),
  }),
  ownerId: z.string().min(1).max(64).nullable(),
  sampleFamily: z.boolean(),
});
export type CloudSettings = z.infer<typeof CloudSettingsSchema>;

/** Only papers the family checked go to the cloud. */
const ConfirmedPaperSchema = PaperSchema.refine((p) => p.status === "confirmed");

const RECORD_SCHEMAS: Record<CloudKind, z.ZodType> = {
  person: PersonSchema,
  visit: VisitRecordSchema,
  dose: DoseSchema,
  paper: ConfirmedPaperSchema,
  history: BackgroundSchema,
  settings: CloudSettingsSchema,
};

/** The id a record must carry for its kind, so a record cannot be filed under another's id. */
export function recordId(kind: CloudKind, record: unknown): string | null {
  const r = record as Record<string, unknown>;
  const id =
    kind === "dose" ? r.key
    : kind === "history" ? r.personId
    : kind === "settings" ? "settings"
    : r.id;
  return typeof id === "string" ? id : null;
}

/** Checks a record against its kind's schema and id; returns the parsed record or null. */
export function parseRecord(kind: CloudKind, id: string, record: unknown): unknown {
  const parsed = RECORD_SCHEMAS[kind].safeParse(record);
  if (!parsed.success) return null;
  return recordId(kind, parsed.data) === id ? parsed.data : null;
}

const Id = z.string().min(1).max(200);
const Timestamp = z.string().min(10).max(40).regex(/^\d{4}-\d{2}-\d{2}[T ][\d:.]+(Z|[+-]\d{2}(:?\d{2})?)$/);

export const UpsertSchema = z.object({
  kind: z.enum(CLOUD_KINDS),
  id: Id,
  patientId: z.string().min(1).max(200).nullable(),
  occurredAt: z.number().finite().nullable(),
  record: z.unknown(),
});
export type Upsert = z.infer<typeof UpsertSchema>;

export const DeleteSchema = z.object({ kind: z.enum(CLOUD_KINDS), id: Id });
export type Delete = z.infer<typeof DeleteSchema>;

export const PageMarkSchema = z.object({ at: Timestamp, kind: z.enum(CLOUD_KINDS), id: Id });
export type PageMark = z.infer<typeof PageMarkSchema>;

export const MAX_UPSERTS = 200;
export const MAX_DELETES = 500;
/** Non-dose deletes allowed in one go without confirm (matches push_changes in the database). */
export const DELETE_BRAKE = 20;
export const MAX_SYNC_BODY_BYTES = 4 * 1024 * 1024;

/** One round trip: save these changes, then send back what changed since `since` (or after `after`). */
export const SyncRequestSchema = z.object({
  upserts: z.array(UpsertSchema).max(MAX_UPSERTS),
  deletes: z.array(DeleteSchema).max(MAX_DELETES),
  confirm: z.boolean(),
  since: Timestamp.nullable(),
  after: PageMarkSchema.nullable(),
});
export type SyncRequest = z.infer<typeof SyncRequestSchema>;

export const PulledSchema = z.object({
  kind: z.enum(CLOUD_KINDS),
  id: Id,
  record: z.unknown(),
  deleted: z.boolean(),
  updatedAt: Timestamp,
});
export type Pulled = z.infer<typeof PulledSchema>;

export const SyncResponseSchema = z.object({
  email: z.string().max(254).nullable(),
  records: z.array(PulledSchema),
  /** Set when there is another page to fetch. */
  next: PageMarkSchema.nullable(),
});
export type SyncResponse = z.infer<typeof SyncResponseSchema>;

export const CredentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(72),
});

/**
 * The privacy notice the family agrees to (DPDP Act 2023, section 5). Change
 * this when the notice's meaning changes: every account is then asked to agree
 * again before its next backup.
 */
export const NOTICE_VERSION = "2026-12-13";

/** Agreeing to the notice, and confirming permission for the rest of the family. */
const ConsentSchema = z.object({ version: z.literal(NOTICE_VERSION), familyPermission: z.literal(true) });

/** Creating an account needs the agreement; signing in sends it when the account has not agreed yet. */
export const SignupSchema = CredentialsSchema.extend({ consent: ConsentSchema });
export const LoginSchema = CredentialsSchema.extend({ consent: ConsentSchema.optional() });
export type Consent = z.infer<typeof ConsentSchema>;

/** Password reset: ask for a code, then send it back with the new password. */
export const ResetStartSchema = CredentialsSchema.pick({ email: true });
export const ResetFinishSchema = CredentialsSchema.extend({
  code: z.string().trim().regex(/^\d{6,10}$/),
  consent: ConsentSchema.optional(),
});
