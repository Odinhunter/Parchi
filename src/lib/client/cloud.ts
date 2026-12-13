"use client";

import { isServerErrorCode, type ApiErrorCode } from "@/lib/api-errors";
import { withBase } from "@/lib/base-path";
import {
  CloudSettingsSchema,
  type Consent,
  MAX_UPSERTS,
  parseRecord,
  SyncResponseSchema,
  type Delete,
  type PageMark,
  type Pulled,
  type SyncRequest,
  type SyncResponse,
} from "@/lib/cloud/protocol";
import {
  changedSince,
  decideFirstSync,
  deletesNeedConfirm,
  fingerprint,
  latestTime,
  mergeDeletes,
  recordKey,
  toUpserts,
  type LocalSnapshot,
} from "@/lib/cloud/sync-core";
import type { Background } from "@/lib/background/schema";
import type { Paper } from "@/lib/papers/schema";
import type { Person } from "@/lib/people";
import type { DoseTaken, Visit } from "@/lib/types";
import * as db from "./db";

/**
 * Cloud backup on the phone. The phone stays the main copy: every screen
 * reads and writes this phone's storage as before, and sync copies changes
 * to and from the family's backup in the background.
 *
 * What is remembered between syncs (in the kv store, under "cloud"):
 * - email: who is signed in (null: not signed in)
 * - sent: a fingerprint of each record as last sent or received, so only changes go up
 * - pendingDeletes: deletes made on this phone, waiting to be sent. Deletes are
 *   written down where they happen, never guessed from a record being missing
 *   (storage can be cleared by the browser without anyone deleting anything).
 * - cursor: the newest change time received, to ask only for newer changes
 */

export interface CloudState {
  email: string | null;
  linked: boolean;
  sent: Record<string, string>;
  pendingDeletes: Delete[];
  cursor: string | null;
  lastSyncedAt: number | null;
}

const KEY = "cloud";
const EMPTY: CloudState = { email: null, linked: false, sent: {}, pendingDeletes: [], cursor: null, lastSyncedAt: null };

export async function loadCloudState(): Promise<CloudState> {
  const raw = await db.loadKv<Partial<CloudState>>(KEY);
  return { ...EMPTY, ...(raw ?? {}) };
}

const saveCloudState = (state: CloudState) => db.saveKv(KEY, state);

export class CloudError extends Error {
  constructor(public readonly code: ApiErrorCode) {
    super(code);
  }
}

export async function post(path: string, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(withBase(`/api/cloud/${path}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new CloudError("offline");
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // handled below
  }
  if (!res.ok) {
    const code = (json as { error?: unknown } | null)?.error;
    throw new CloudError(isServerErrorCode(code) ? code : "upstream_error");
  }
  return json;
}

/** "reset": a new password with the code emailed for it (signs in too). */
export type SignInMode = "login" | "signup" | "reset";

/** Whether this server has cloud backup set up, and can email password-reset codes. */
export async function cloudFeatures(): Promise<{ cloud: boolean; passwordReset: boolean }> {
  try {
    const res = await fetch(withBase("/api/status"), { cache: "no-store" });
    const body = (await res.json()) as { cloud?: unknown; passwordReset?: unknown };
    return { cloud: body.cloud === true, passwordReset: body.cloud === true && body.passwordReset === true };
  } catch {
    return { cloud: false, passwordReset: false };
  }
}

/** Whether this server has cloud backup set up. */
export async function cloudAvailable(): Promise<boolean> {
  return (await cloudFeatures()).cloud;
}

/** Asks for a password-reset code by email. Returns an error code, or null (sent, if the account exists). */
export function requestResetCode(email: string): Promise<ApiErrorCode | null> {
  return serial(async () => {
    try {
      await post("reset/start", { email });
      return null;
    } catch (err) {
      return err instanceof CloudError ? err.code : "upstream_error";
    }
  });
}

// One cloud request at a time: Supabase replaces the refresh token on each
// use, so two requests refreshing at once could end the session.
let chain: Promise<unknown> = Promise.resolve();
export function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

async function snapshot(): Promise<LocalSnapshot> {
  const settings = await db.loadSettings();
  const [people, visits, doses, papers, backgrounds] = await Promise.all([
    db.loadPeople(),
    db.loadVisits(settings.ownerId),
    db.loadDoses(),
    db.loadPapers(),
    db.loadBackgrounds(),
  ]);
  return { settings, people, visits, doses, papers, backgrounds };
}

async function syncCall(request: SyncRequest): Promise<SyncResponse> {
  const parsed = SyncResponseSchema.safeParse(await post("sync", request));
  if (!parsed.success) throw new CloudError("upstream_error");
  return parsed.data;
}

/** Reads the whole backup (no changes sent). */
async function pullAll(): Promise<Pulled[]> {
  const out: Pulled[] = [];
  let after: PageMark | null = null;
  for (let page = 0; page < 200; page++) {
    const res = await syncCall({ upserts: [], deletes: [], confirm: false, since: null, after });
    out.push(...res.records);
    if (!res.next) break;
    after = res.next;
  }
  return out;
}

/**
 * Writes records received from the backup into this phone's storage, each
 * checked against the same schema as everything else. Records that match what
 * is already here are skipped. Returns whether anything changed.
 */
async function applyPulled(records: readonly Pulled[], state: CloudState): Promise<boolean> {
  let changed = false;
  const localVisits = new Map((await db.loadVisits(null)).map((v) => [v.id, v]));
  for (const r of records) {
    const key = recordKey(r.kind, r.id);
    if (r.deleted) {
      if (!(key in state.sent)) continue;
      delete state.sent[key];
      changed = true;
      if (r.kind === "person") await db.deletePersonRecord(r.id);
      else if (r.kind === "visit") await db.deleteVisitRecord(r.id);
      else if (r.kind === "dose") await db.deleteDose(r.id);
      else if (r.kind === "paper") await db.deletePaper(r.id);
      else if (r.kind === "history") await db.deleteBackground(r.id);
      continue;
    }
    const record = parseRecord(r.kind, r.id, r.record);
    if (record === null) continue;
    const print = fingerprint(record);
    if (state.sent[key] === print) continue;
    state.sent[key] = print;
    changed = true;
    if (r.kind === "person") await db.savePerson(record as Person);
    else if (r.kind === "visit") {
      // Recordings and photos never travel; keep this phone's own if it has them.
      const own = localVisits.get(r.id);
      await db.saveVisit({
        ...(record as Omit<Visit, "audio" | "audioType" | "photo" | "photoType">),
        audio: own?.audio ?? null,
        audioType: own?.audioType ?? null,
        photo: own?.photo ?? null,
        photoType: own?.photoType ?? null,
      });
    } else if (r.kind === "dose") await db.saveDose(record as DoseTaken);
    else if (r.kind === "paper") await db.savePaper(record as Paper);
    else if (r.kind === "history") await db.saveBackground(record as Background);
    else if (r.kind === "settings") {
      const s = CloudSettingsSchema.parse(record);
      const current = await db.loadSettings();
      await db.saveSettings({
        ...current,
        language: s.language ?? current.language,
        meals: s.meals,
        ownerId: s.ownerId ?? current.ownerId,
        activePersonId: current.activePersonId ?? s.ownerId,
        sampleFamily: s.sampleFamily,
      });
    }
  }
  return changed;
}

/** Sends this phone's changes and receives the backup's, in as many round trips as needed. */
async function exchange(state: CloudState, confirmDeletes: boolean): Promise<boolean> {
  const local = await snapshot();
  const changes = changedSince(toUpserts(local), state.sent);
  let deletes = state.pendingDeletes;
  const confirm = confirmDeletes || deletesNeedConfirm(deletes);
  let changed = false;
  let after: PageMark | null = null;
  let i = 0;
  let cursor = state.cursor;
  for (let round = 0; round < 500; round++) {
    const batch = changes.slice(i, i + MAX_UPSERTS);
    i += batch.length;
    const res = await syncCall({ upserts: batch, deletes, confirm, since: state.cursor, after });
    // Saved: remember what was sent, and forget the deletes that went through.
    for (const u of batch) state.sent[recordKey(u.kind, u.id)] = fingerprint(u.record);
    for (const d of deletes) delete state.sent[recordKey(d.kind, d.id)];
    state.pendingDeletes = state.pendingDeletes.filter((p) => !deletes.some((d) => d.kind === p.kind && d.id === p.id));
    deletes = [];
    if (await applyPulled(res.records, state)) changed = true;
    cursor = latestTime(cursor, res.records);
    await saveCloudState(state);
    after = res.next;
    if (i >= changes.length && !after) break;
  }
  state.cursor = cursor;
  state.lastSyncedAt = Date.now();
  await saveCloudState(state);
  return changed;
}

export type SyncOutcome =
  | { ok: true; changed: boolean; email: string | null }
  | { ok: false; needsChoice: true; email: string | null }
  | { ok: false; needsChoice: false; code: ApiErrorCode; signedOut: boolean };

function failure(err: unknown): SyncOutcome {
  const code = err instanceof CloudError ? err.code : "upstream_error";
  return { ok: false, needsChoice: false, code, signedOut: code === "signed_out" };
}

/**
 * Syncs now. The first time on this phone it first reads the backup and
 * decides (see decideFirstSync); when two different families would mix it
 * stops and returns needsChoice, and nothing is changed.
 */
export function syncNow(options: { replaceLocal?: boolean } = {}): Promise<SyncOutcome> {
  return serial(async () => {
    const state = await loadCloudState();
    if (!state.email) return { ok: false, needsChoice: false, code: "signed_out", signedOut: true } as const;
    try {
      if (!state.linked) {
        const cloud = await pullAll();
        const people = await db.loadPeople();
        const decision = options.replaceLocal ? "replace" : decideFirstSync(people, cloud);
        if (decision === "ask") return { ok: false, needsChoice: true, email: state.email } as const;
        if (decision === "replace") {
          await db.clearAll();
          const fresh: CloudState = { ...EMPTY, email: state.email, linked: true };
          await applyPulled(cloud, fresh);
          fresh.cursor = latestTime(null, cloud);
          fresh.lastSyncedAt = Date.now();
          await saveCloudState(fresh);
          return { ok: true, changed: true, email: state.email } as const;
        }
        state.linked = true;
        if (decision === "merge") await applyPulled(cloud, state);
        state.cursor = latestTime(null, cloud);
        await saveCloudState(state);
      }
      const changed = await exchange(state, false);
      return { ok: true, changed, email: state.email } as const;
    } catch (err) {
      const outcome = failure(err);
      if (!outcome.ok && !outcome.needsChoice && outcome.signedOut) await saveCloudState({ ...EMPTY });
      return outcome;
    }
  });
}

/**
 * Signs in or creates the account. Creating one needs the agreement to the
 * privacy notice; signing in sends it only when given (the server answers
 * "consent_needed" for an account that has not agreed yet). The first sync is
 * the caller's next step.
 */
export function signIn(
  mode: SignInMode,
  email: string,
  password: string,
  consent: Consent | null,
  resetCode?: string,
): Promise<{ ok: true } | { ok: false; code: ApiErrorCode }> {
  return serial(async () => {
    try {
      if (mode === "signup" && !consent) return { ok: false, code: "consent_needed" } as const;
      const path = mode === "reset" ? "reset/finish" : mode;
      const payload: Record<string, unknown> = { email, password };
      if (consent) payload.consent = consent;
      if (mode === "reset") payload.code = resetCode ?? "";
      const body = (await post(path, payload)) as { email?: unknown };
      const signedInAs = typeof body.email === "string" ? body.email : email;
      const previous = await loadCloudState();
      // Another account than last time on this phone: start its bookkeeping afresh.
      const state = previous.email === signedInAs ? previous : { ...EMPTY };
      await saveCloudState({ ...state, email: signedInAs, linked: previous.email === signedInAs && previous.linked });
      return { ok: true } as const;
    } catch (err) {
      return { ok: false, code: err instanceof CloudError ? err.code : "upstream_error" } as const;
    }
  });
}

/** Records the signed-in account's agreement to the current privacy notice. Returns an error code, or null. */
export function sendConsent(consent: Consent): Promise<ApiErrorCode | null> {
  return serial(async () => {
    try {
      await post("consent", { consent });
      return null;
    } catch (err) {
      return err instanceof CloudError ? err.code : "upstream_error";
    }
  });
}

/**
 * Deletes the account and the family's whole backup (this is how consent is
 * withdrawn). The caller then clears this phone. Returns an error code, or null.
 */
export function deleteAccount(): Promise<ApiErrorCode | null> {
  return serial(async () => {
    try {
      await post("delete-account", { confirm: "delete my account" });
      await saveCloudState({ ...EMPTY });
      return null;
    } catch (err) {
      return err instanceof CloudError ? err.code : "upstream_error";
    }
  });
}

/** Signs out. This phone keeps every record; the backup is kept too. */
export function signOut(): Promise<void> {
  return serial(async () => {
    try {
      await post("logout", {});
    } catch {
      // Forget the session here either way.
    }
    await saveCloudState({ ...EMPTY });
  });
}

/** Writes deletes made on this phone onto the waiting list (only while signed in). */
export function recordDeletes(deletes: readonly Delete[]): Promise<void> {
  if (deletes.length === 0) return Promise.resolve();
  // In turn with syncs, so a sync in progress cannot overwrite the list.
  return serial(async () => {
    const state = await loadCloudState();
    if (!state.email || !state.linked) return;
    await saveCloudState({ ...state, pendingDeletes: mergeDeletes(state.pendingDeletes, deletes) });
  });
}
