import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMediaKey, MEDIA_FOLDERS, mediaForDeleted } from "@/lib/cloud/media";

/**
 * Photos and recordings in Supabase Storage, always with the signed-in user's
 * token: the bucket's row rules let each family reach only its own folder.
 */

export const BUCKET = "media";
const PAGE = 1000;

export const objectPath = (familyId: string, key: string) => `${familyId}/${key}`;

/** Every file in one folder of the family's backup (names only within the folder). */
async function listFolder(db: SupabaseClient, familyId: string, folder: string, search?: string) {
  const out: Array<{ name: string; size: number }> = [];
  for (let offset = 0; offset < 100 * PAGE; offset += PAGE) {
    const { data, error } = await db.storage.from(BUCKET).list(`${familyId}/${folder}`, { limit: PAGE, offset, search, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error("storage list failed");
    for (const f of data ?? []) {
      // Folders come back without an id.
      if (f.id) out.push({ name: f.name, size: Number((f.metadata as { size?: unknown } | null)?.size ?? 0) || 0 });
    }
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

/** Every photo and recording in the family's backup, by key. */
export async function listFamilyMedia(db: SupabaseClient, familyId: string): Promise<Array<{ key: string; size: number }>> {
  const files: Array<{ key: string; size: number }> = [];
  for (const folder of MEDIA_FOLDERS) {
    for (const f of await listFolder(db, familyId, folder)) {
      const key = `${folder}/${f.name}`;
      if (isMediaKey(key)) files.push({ key, size: f.size });
    }
  }
  return files;
}

/** Removes files by key, in batches. */
export async function removeMedia(db: SupabaseClient, familyId: string, keys: readonly string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 100) {
    const batch = keys.slice(i, i + 100).map((k) => objectPath(familyId, k));
    const { error } = await db.storage.from(BUCKET).remove(batch);
    if (error) throw new Error("storage remove failed");
  }
}

/** Removes the photos and recordings that belonged to deleted visits and papers. */
export async function removeMediaForDeletes(db: SupabaseClient, familyId: string, deletes: ReadonlyArray<{ kind: string; id: string }>): Promise<void> {
  const keys: string[] = [];
  for (const d of deletes) {
    const { exact, pagePrefix } = mediaForDeleted(d.kind, d.id);
    keys.push(...exact);
    if (pagePrefix) {
      for (const f of await listFolder(db, familyId, "page", pagePrefix)) {
        if (f.name.startsWith(pagePrefix)) keys.push(`page/${f.name}`);
      }
    }
  }
  if (keys.length > 0) await removeMedia(db, familyId, keys);
}

/** Removes every file in the family's backup (deleting the account). */
export async function removeAllMedia(db: SupabaseClient, familyId: string): Promise<void> {
  const files = await listFamilyMedia(db, familyId);
  await removeMedia(db, familyId, files.map((f) => f.key));
}
