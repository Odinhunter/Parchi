import type { Background } from "@/lib/background/schema";
import type { Paper } from "@/lib/papers/schema";
import type { Person } from "@/lib/people";
import type { DoseTaken, Settings, Visit } from "@/lib/types";
import { parseRecord, type CloudKind, type CloudSettings, type Delete, type Pulled, type Upsert } from "./protocol";

/**
 * The parts of cloud sync that are plain logic, so they are unit tested:
 * turning the phone's records into what is sent, deciding what changed, and
 * what to do the first time a phone signs in.
 */

export interface LocalSnapshot {
  settings: Settings;
  people: Person[];
  visits: Visit[];
  doses: DoseTaken[];
  papers: Paper[];
  backgrounds: Background[];
}

export const recordKey = (kind: CloudKind, id: string) => `${kind}:${id}`;

/** JSON with object keys sorted, so the same record always gives the same text (the database reorders keys). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

/** A short fingerprint of a record's content (FNV-1a, 64 bits as two halves). Not for security: only "did it change". */
export function fingerprint(value: unknown): string {
  const text = stableStringify(value);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}:${text.length}`;
}

function cloudSettings(s: Settings): CloudSettings {
  return { language: s.language, meals: s.meals, ownerId: s.ownerId, sampleFamily: s.sampleFamily };
}

/**
 * Everything on this phone that belongs in the backup, each record checked
 * against its schema exactly as the server will check it. Photos and
 * recordings are left out; only papers the family confirmed go up.
 */
export function toUpserts(local: LocalSnapshot): Upsert[] {
  const out: Upsert[] = [];
  const add = (kind: CloudKind, id: string, raw: unknown, patientId: string | null, occurredAt: number | null) => {
    const record = parseRecord(kind, id, raw);
    if (record !== null) out.push({ kind, id, patientId, occurredAt, record });
  };
  const visitOwner = new Map(local.visits.map((v) => [v.id, v.personId]));

  if (local.settings.ownerId) add("settings", "settings", cloudSettings(local.settings), null, null);
  for (const p of local.people) add("person", p.id, p, p.id, p.createdAt);
  for (const v of local.visits) add("visit", v.id, v, v.personId, v.createdAt);
  for (const d of local.doses) add("dose", d.key, d, visitOwner.get(d.key.split(":")[0]) ?? null, d.takenAt);
  for (const p of local.papers) {
    if (p.status !== "confirmed") continue;
    const occurred = p.date ? Date.parse(`${p.date}T00:00:00Z`) : p.addedAt;
    add("paper", p.id, p, p.personId, Number.isFinite(occurred) ? occurred : p.addedAt);
  }
  for (const b of local.backgrounds) add("history", b.personId, b, b.personId, null);
  return out;
}

/** The records whose content differs from what was last sent (or received). */
export function changedSince(upserts: readonly Upsert[], sent: Readonly<Record<string, string>>): Upsert[] {
  return upserts.filter((u) => sent[recordKey(u.kind, u.id)] !== fingerprint(u.record));
}

/**
 * What deleting a person removes from the backup: them, their visits, doses
 * taken from those visits, their papers and their health history.
 */
export function deletesForPerson(personId: string, local: Pick<LocalSnapshot, "visits" | "doses" | "papers">): Delete[] {
  const visitIds = new Set(local.visits.filter((v) => v.personId === personId).map((v) => v.id));
  return [
    { kind: "person", id: personId },
    ...[...visitIds].map((id): Delete => ({ kind: "visit", id })),
    ...local.doses.filter((d) => visitIds.has(d.key.split(":")[0])).map((d): Delete => ({ kind: "dose", id: d.key })),
    ...local.papers.filter((p) => p.personId === personId).map((p): Delete => ({ kind: "paper", id: p.id })),
    { kind: "history", id: personId },
  ];
}

/** Adds deletes to the waiting list once each. */
export function mergeDeletes(pending: readonly Delete[], more: readonly Delete[]): Delete[] {
  const seen = new Set(pending.map((d) => recordKey(d.kind, d.id)));
  const out = [...pending];
  for (const d of more) {
    const k = recordKey(d.kind, d.id);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(d);
    }
  }
  return out;
}

/** True when the deletes need confirm (they would trip the database's brake): only an explicit person delete does that. */
export function deletesNeedConfirm(deletes: readonly Delete[]): boolean {
  return deletes.some((d) => d.kind === "person");
}

export type FirstSync = "upload" | "replace" | "merge" | "ask";

/**
 * The first sync after signing in on this phone:
 * - the backup is empty: upload this phone;
 * - this phone has no records of its own (nothing, or only the sample family): replace it with the backup;
 * - this phone's own people are all in the backup (same family, signed in again): merge;
 * - otherwise two different families would mix: ask first.
 */
export function decideFirstSync(localPeople: readonly Person[], cloud: readonly Pulled[]): FirstSync {
  const cloudPeople = new Set(cloud.filter((r) => r.kind === "person" && !r.deleted).map((r) => r.id));
  const anyInCloud = cloud.some((r) => !r.deleted);
  if (!anyInCloud) return "upload";
  const own = localPeople.filter((p) => !p.sample);
  if (own.length === 0) return "replace";
  if (own.every((p) => cloudPeople.has(p.id))) return "merge";
  return "ask";
}

/** The newest change time seen, kept as the database's own text so no precision is lost. */
export function latestTime(current: string | null, records: readonly Pulled[]): string | null {
  let best = current;
  for (const r of records) if (best === null || Date.parse(r.updatedAt) > Date.parse(best) || (Date.parse(r.updatedAt) === Date.parse(best) && r.updatedAt > best)) best = r.updatedAt;
  return best;
}
