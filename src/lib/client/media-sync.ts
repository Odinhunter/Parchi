"use client";

import { isServerErrorCode } from "@/lib/api-errors";
import { withBase } from "@/lib/base-path";
import {
  looksLike,
  MAX_MEDIA_BYTES,
  MediaListResponseSchema,
  mediaTypeFor,
  pageKey,
  parseMediaKey,
  visitAudioKey,
  visitPhotoKey,
} from "@/lib/cloud/media";
import { pageId } from "@/lib/papers/schema";
import { CloudError, loadCloudState, post, serial } from "./cloud";
import * as db from "./db";

/**
 * Photos and recordings in the family's backup, kept apart from record sync
 * so a slow upload never holds up the records. Each file goes in its own
 * request, in turn with record syncs (one cloud request at a time).
 *
 * Remembered in the kv store under "cloudMedia": for each file key, a
 * fingerprint of what was last sent or received (a page's SHA-256, or a
 * recording's or photo's size; those never change once saved).
 *
 * Only the family's own records travel: never the sample family, and only
 * papers the family checked.
 */

interface MediaState {
  email: string | null;
  sent: Record<string, string>;
}

const KEY = "cloudMedia";

async function loadMediaState(email: string): Promise<MediaState> {
  const raw = await db.loadKv<MediaState>(KEY);
  return raw && raw.email === email && raw.sent ? raw : { email, sent: {} };
}

const saveMediaState = (state: MediaState) => db.saveKv(KEY, state);

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

interface LocalFile {
  key: string;
  fingerprint: string;
  size: number;
  load: () => Promise<Blob | null>;
}

/** The photos and recordings on this phone that belong in the backup. */
async function localFiles(): Promise<LocalFile[]> {
  const people = await db.loadPeople();
  const samplePeople = new Set(people.filter((p) => p.sample).map((p) => p.id));
  const files: LocalFile[] = [];
  for (const v of await db.loadVisits(null)) {
    if (v.sample || samplePeople.has(v.personId)) continue;
    const audio = v.audio;
    if (audio && audio.byteLength > 0) {
      files.push({ key: visitAudioKey(v.id), fingerprint: `size:${audio.byteLength}`, size: audio.byteLength, load: async () => new Blob([audio], { type: "audio/wav" }) });
    }
    const photo = v.photo;
    if (photo && photo.byteLength > 0) {
      files.push({ key: visitPhotoKey(v.id), fingerprint: `size:${photo.byteLength}`, size: photo.byteLength, load: async () => new Blob([photo], { type: "image/jpeg" }) });
    }
  }
  for (const paper of await db.loadPapers()) {
    if (paper.status !== "confirmed" || samplePeople.has(paper.personId)) continue;
    for (let index = 0; index < paper.pages; index++) {
      const page = await db.loadPaperPage(pageId(paper.id, index));
      if (!page) continue;
      files.push({ key: pageKey(paper.id, index), fingerprint: page.hash, size: page.image.size, load: async () => page.image });
    }
  }
  return files;
}

async function upload(key: string, blob: Blob): Promise<void> {
  let res: Response;
  try {
    res = await fetch(withBase(`/api/cloud/media/put?key=${encodeURIComponent(key)}`), {
      method: "POST",
      headers: { "Content-Type": mediaTypeFor(key) },
      body: blob,
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new CloudError("offline");
  }
  if (!res.ok) throw new CloudError(await errorCode(res));
}

async function download(key: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(withBase("/api/cloud/media/get"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch {
    throw new CloudError("offline");
  }
  if (!res.ok) throw new CloudError(await errorCode(res));
  const type = mediaTypeFor(key);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength > MAX_MEDIA_BYTES || !looksLike(type, bytes)) throw new CloudError("upstream_error");
  return new Blob([bytes], { type });
}

async function errorCode(res: Response) {
  try {
    const code = ((await res.json()) as { error?: unknown }).error;
    return isServerErrorCode(code) ? code : "upstream_error";
  } catch {
    return "upstream_error" as const;
  }
}

/** Saves a downloaded file where it belongs, if its visit or page is on this phone and still lacks it. */
async function saveDownloaded(key: string, blob: Blob): Promise<boolean> {
  const target = parseMediaKey(key);
  if (!target) return false;
  if (target.kind === "page") {
    const paper = (await db.loadPapers()).find((p) => p.id === target.paperId);
    if (!paper || target.index >= paper.pages) return false;
    if (await db.loadPaperPage(pageId(paper.id, target.index))) return false;
    await db.savePaperPage({ id: pageId(paper.id, target.index), paperId: paper.id, personId: paper.personId, index: target.index, image: blob, hash: await sha256(blob) });
    return true;
  }
  // Read the visit again just before saving, so an edit made meanwhile is kept.
  const visit = (await db.loadVisits(null)).find((v) => v.id === target.visitId);
  if (!visit) return false;
  const bytes = await blob.arrayBuffer();
  if (target.kind === "visit-audio") {
    if (visit.audio) return false;
    await db.saveVisit({ ...visit, audio: bytes, audioType: "audio/wav" });
  } else {
    if (visit.photo) return false;
    await db.saveVisit({ ...visit, photo: bytes, photoType: "image/jpeg" });
  }
  return true;
}

/** Whether a backed-up file has a home on this phone that lacks it. */
async function wanted(key: string, local: ReadonlySet<string>): Promise<boolean> {
  if (local.has(key)) return false;
  const target = parseMediaKey(key);
  if (!target) return false;
  if (target.kind === "page") {
    const paper = (await db.loadPapers()).find((p) => p.id === target.paperId);
    return !!paper && target.index < paper.pages;
  }
  return (await db.loadVisits(null)).some((v) => v.id === target.visitId);
}

export interface MediaOutcome {
  /** Files on this phone not yet in the backup. */
  waiting: number;
  /** Files that arrived from the backup (screens should reload). */
  received: number;
}

/**
 * Sends this phone's photos and recordings that are not in the backup yet, and
 * fetches the ones this phone lacks, at most `budget` files per call (the rest
 * go next time). Throws a CloudError when the backup can't be reached.
 */
export async function syncMedia(budget = 20): Promise<MediaOutcome> {
  const cloud = await loadCloudState();
  if (!cloud.email || !cloud.linked) return { waiting: 0, received: 0 };
  const state = await loadMediaState(cloud.email);
  const local = await localFiles();
  const listed = MediaListResponseSchema.safeParse(await serial(() => post("media/list", {})));
  if (!listed.success) throw new CloudError("upstream_error");
  const remote = new Map(listed.data.files.map((f) => [f.key, f.size]));

  let transfers = 0;
  let waiting = 0;
  for (const file of local) {
    if (state.sent[file.key] === file.fingerprint) continue;
    // Already there (sent from another phone, or before this phone forgot): just note it.
    if (remote.get(file.key) === file.size) {
      state.sent[file.key] = file.fingerprint;
      continue;
    }
    if (transfers >= budget || file.size > MAX_MEDIA_BYTES) {
      if (file.size <= MAX_MEDIA_BYTES) waiting++;
      continue;
    }
    const blob = await file.load();
    if (!blob) continue;
    await serial(() => upload(file.key, blob));
    transfers++;
    state.sent[file.key] = file.fingerprint;
    await saveMediaState(state);
  }

  let received = 0;
  const localKeys = new Set(local.map((f) => f.key));
  for (const key of remote.keys()) {
    if (transfers >= budget) break;
    if (!(await wanted(key, localKeys))) continue;
    const blob = await serial(() => download(key));
    transfers++;
    if (await saveDownloaded(key, blob)) {
      received++;
      state.sent[key] = key.startsWith("page/") ? await sha256(blob) : `size:${blob.size}`;
    }
  }
  await saveMediaState(state);
  return { waiting, received };
}

/** How many of this phone's files are not in the backup yet, without asking the server. */
export async function countWaitingMedia(): Promise<number> {
  const cloud = await loadCloudState();
  if (!cloud.email || !cloud.linked) return 0;
  const state = await loadMediaState(cloud.email);
  return (await localFiles()).filter((f) => f.size <= MAX_MEDIA_BYTES && state.sent[f.key] !== f.fingerprint).length;
}

/** Sends every waiting file (before signing out). Returns how many are still waiting. */
export async function sendAllMedia(): Promise<number> {
  for (let round = 0; round < 50; round++) {
    const { waiting } = await syncMedia(50);
    if (waiting === 0) return 0;
  }
  return 1;
}
