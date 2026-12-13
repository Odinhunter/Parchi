import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { isLanguageCode, type LanguageCode } from "@/lib/languages";
import { BackgroundSchema, type Background } from "@/lib/background/schema";
import { PaperSchema, type Paper, type PaperPage } from "@/lib/papers/schema";
import { PersonSchema, type Person } from "@/lib/people";
import { PlanSchema } from "@/lib/plan";
import { DEFAULT_SETTINGS, type DoseTaken, type Settings, type Visit } from "@/lib/types";

/**
 * Everything the app remembers lives here, in the browser on this device.
 * If the browser blocks storage (private mode, some iPhone settings), the app
 * keeps working from memory for the session instead of failing.
 */

interface Schema extends DBSchema {
  kv: { key: string; value: unknown };
  visits: { key: string; value: Visit; indexes: { byPerson: string } };
  doses: { key: string; value: DoseTaken };
  tts: { key: string; value: { audio: ArrayBuffer; type: string; savedAt: number } };
  people: { key: string; value: Person };
  /** Each person's health history, keyed by person id. */
  background: { key: string; value: Background };
  /** Old papers' details and readings; the photos are in paperPages, so lists never load them. */
  papers: { key: string; value: Paper; indexes: { byPerson: string } };
  paperPages: { key: string; value: PaperPage; indexes: { byPaper: string; byPerson: string } };
}

type Store = "kv" | "visits" | "doses" | "tts" | "people" | "background" | "papers" | "paperPages";
const STORES: readonly Store[] = ["kv", "visits", "doses", "tts", "people", "background", "papers", "paperPages"];
const DB_NAME = "voice-health-card";
const DB_VERSION = 4;

let dbPromise: Promise<IDBPDatabase<Schema> | null> | null = null;
const memory: Record<Store, Map<string, unknown>> = {
  kv: new Map(),
  visits: new Map(),
  doses: new Map(),
  tts: new Map(),
  people: new Map(),
  background: new Map(),
  papers: new Map(),
  paperPages: new Map(),
};

/**
 * Version 1 kept one patient inside the settings. Version 2 keeps a family:
 * the old patient becomes the phone holder and every old visit is theirs.
 * Runs inside the upgrade transaction, so it either all happens or none of it.
 */
export function legacyOwner(raw: unknown, hasVisits: boolean, now: number): Person | null {
  const old = (raw ?? {}) as { language?: unknown; patient?: { name?: unknown; age?: unknown; sex?: unknown } | null };
  if (!old.patient && !hasVisits) return null;
  const language: LanguageCode = isLanguageCode(old.language) ? old.language : "en-IN";
  const name = typeof old.patient?.name === "string" && old.patient.name.trim() ? old.patient.name.trim().slice(0, 60) : "Me";
  const age = typeof old.patient?.age === "number" && old.patient.age >= 0 && old.patient.age <= 120 ? old.patient.age : null;
  const sex = old.patient?.sex === "F" || old.patient?.sex === "M" || old.patient?.sex === "other" ? old.patient.sex : null;
  return {
    id: crypto.randomUUID(),
    name,
    relation: "self",
    language,
    birthYear: age === null ? null : new Date(now).getFullYear() - age,
    sex,
    createdAt: now,
    sample: false,
  };
}

/** The old app's sample mode: its sample patient, and nothing but sample visits. */
export function isLegacySampleOnly(raw: unknown, visits: ReadonlyArray<{ sample: boolean }>): boolean {
  const old = (raw ?? {}) as { seeded?: unknown; patient?: { name?: unknown } | null };
  if (old.seeded !== true) return false;
  const samplePatient = !old.patient || old.patient.name === "Sunita Sharma";
  return samplePatient && visits.every((v) => v.sample);
}

function stripLegacy(raw: Record<string, unknown>, ownerId: string | null): Record<string, unknown> {
  const rest = { ...raw };
  delete rest.patient;
  delete rest.seeded;
  return { ...rest, ownerId, activePersonId: ownerId, sampleFamily: false };
}

function db(): Promise<IDBPDatabase<Schema> | null> {
  if (!dbPromise) {
    dbPromise = (async () => {
      try {
        if (typeof indexedDB === "undefined") return null;
        const opened = await openDB<Schema>(DB_NAME, DB_VERSION, {
          async upgrade(database, oldVersion, _newVersion, tx) {
            if (oldVersion < 1) {
              database.createObjectStore("kv");
              database.createObjectStore("visits", { keyPath: "id" });
              database.createObjectStore("doses", { keyPath: "key" });
              database.createObjectStore("tts");
            }
            if (oldVersion < 2) {
              database.createObjectStore("people", { keyPath: "id" });
              const visits = tx.objectStore("visits");
              visits.createIndex("byPerson", "personId");
              const kv = tx.objectStore("kv");
              const raw = (await kv.get("settings")) as Record<string, unknown> | undefined;
              const old: Array<{ id: string; sample: boolean }> = [];
              let cursor = await visits.openCursor();
              while (cursor) {
                old.push({ id: cursor.value.id, sample: cursor.value.sample === true });
                cursor = await cursor.continue();
              }
              // Someone who only ever played the old sample has nothing of their own:
              // drop the sample and start onboarding, rather than turning the old sample patient into a real person.
              if (isLegacySampleOnly(raw, old)) {
                for (const v of old) await visits.delete(v.id);
                if (raw) await kv.put(stripLegacy(raw, null), "settings");
              } else {
                const owner = legacyOwner(raw, old.length > 0, Date.now());
                if (owner) {
                  await tx.objectStore("people").put(owner);
                  let c = await visits.openCursor();
                  while (c) {
                    await c.update({ ...c.value, personId: owner.id });
                    c = await c.continue();
                  }
                }
                // Always written when there is an owner, so onboarding does not start again.
                if (raw || owner) await kv.put(stripLegacy(raw ?? { ...DEFAULT_SETTINGS }, owner?.id ?? null), "settings");
              }
            }
            // Version 3 adds health histories; nothing older changes.
            if (oldVersion < 3) database.createObjectStore("background", { keyPath: "personId" });
            // Version 4 adds old papers and their photos; nothing older changes.
            if (oldVersion < 4) {
              database.createObjectStore("papers", { keyPath: "id" }).createIndex("byPerson", "personId");
              const pages = database.createObjectStore("paperPages", { keyPath: "id" });
              pages.createIndex("byPaper", "paperId");
              pages.createIndex("byPerson", "personId");
            }
          },
        });
        // Ask the browser not to clear our data under storage pressure.
        void navigator.storage?.persist?.().catch(() => undefined);
        return opened;
      } catch {
        return null;
      }
    })();
  }
  return dbPromise;
}

/** Tests only: forget the open connection so the next call opens the database again. */
export async function resetForTests(): Promise<void> {
  const d = await dbPromise;
  d?.close();
  dbPromise = null;
  for (const m of Object.values(memory)) m.clear();
}

/** True when storage works; false when the app is keeping things in memory only (private mode). */
export async function storageWorks(): Promise<boolean> {
  return (await db()) !== null;
}

async function getAll<T>(store: "visits" | "doses" | "people" | "background" | "papers"): Promise<T[]> {
  const d = await db();
  if (!d) return [...memory[store].values()] as T[];
  try {
    return (await d.getAll(store)) as T[];
  } catch {
    return [...memory[store].values()] as T[];
  }
}

async function put(store: Store, value: unknown, key?: string): Promise<void> {
  const d = await db();
  const v = value as { id?: string; key?: string; personId?: string };
  const memKey = key ?? (store === "background" ? v.personId : (v.id ?? v.key)) ?? "";
  memory[store].set(memKey, value);
  if (!d) return;
  try {
    if (store === "kv" || store === "tts") await d.put(store, value as never, key);
    else await d.put(store, value as never);
  } catch {
    // Keep the in-memory copy.
  }
}

export async function loadSettings(): Promise<Settings> {
  const d = await db();
  let raw: unknown = memory.kv.get("settings");
  if (d) {
    try {
      raw = (await d.get("kv", "settings")) ?? raw;
    } catch {
      // fall back to memory
    }
  }
  const s = (raw ?? {}) as Partial<Settings>;
  return {
    language: isLanguageCode(s.language) ? s.language : null,
    meals: s.meals && typeof s.meals.breakfast === "number" ? s.meals : DEFAULT_SETTINGS.meals,
    ownerId: typeof s.ownerId === "string" ? s.ownerId : null,
    activePersonId: typeof s.activePersonId === "string" ? s.activePersonId : null,
    sampleFamily: s.sampleFamily === true,
  };
}

export const saveSettings = (settings: Settings) => put("kv", settings, "settings");

/**
 * Loads visits, skipping any record that does not match the expected shape.
 * A visit with no person (should not happen after the upgrade) goes to the phone holder.
 */
export async function loadVisits(ownerId: string | null): Promise<Visit[]> {
  const all = await getAll<Visit>("visits");
  return all
    .filter((v) => typeof v?.id === "string" && typeof v.createdAt === "number" && PlanSchema.safeParse(v.plan).success)
    .map((v) => (typeof v.personId === "string" ? v : { ...v, personId: ownerId ?? "" }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export const saveVisit = (visit: Visit) => put("visits", visit);

/** Loads the family, skipping any record that does not match the expected shape. */
export async function loadPeople(): Promise<Person[]> {
  const all = await getAll<unknown>("people");
  return all.flatMap((p) => {
    const parsed = PersonSchema.safeParse(p);
    return parsed.success ? [parsed.data] : [];
  });
}

export const savePerson = (person: Person) => put("people", person);

async function remove(store: Store, key: string): Promise<void> {
  memory[store].delete(key);
  const d = await db();
  if (!d) return;
  try {
    await d.delete(store, key);
  } catch {
    // The in-memory copy is already gone.
  }
}

/** Removes a person with everything recorded for them: visits, doses marked taken, health history, papers and their photos. */
export async function deletePerson(personId: string, visits: readonly Visit[], doses: readonly DoseTaken[]): Promise<void> {
  const theirVisits = visits.filter((v) => v.personId === personId).map((v) => v.id);
  const theirDoses = doses.filter((d) => theirVisits.some((id) => d.key.startsWith(`${id}:`))).map((d) => d.key);
  const theirPapers = (await loadPapers()).filter((p) => p.personId === personId);
  await Promise.all([
    ...theirVisits.map((id) => remove("visits", id)),
    ...theirDoses.map((key) => remove("doses", key)),
    ...theirPapers.map((p) => deletePaper(p.id)),
    remove("people", personId),
    remove("background", personId),
  ]);
}

/**
 * Loads every paper, skipping any record that does not match the expected
 * shape. A paper left "reading" when the app was closed goes back to waiting,
 * so it is read again instead of spinning for ever.
 */
export async function loadPapers(): Promise<Paper[]> {
  const all = await getAll<unknown>("papers");
  return all.flatMap((p) => {
    const parsed = PaperSchema.safeParse(p);
    if (!parsed.success) return [];
    return [parsed.data.status === "reading" ? { ...parsed.data, status: "waiting" as const } : parsed.data];
  });
}

export const savePaper = (paper: Paper) => put("papers", PaperSchema.parse(paper));

export const savePaperPage = (page: PaperPage) => put("paperPages", page);

/** One page's photo, or null if it is gone (or storage is blocked and the app was reloaded). */
export async function loadPaperPage(id: string): Promise<PaperPage | null> {
  const d = await db();
  const fromMemory = (memory.paperPages.get(id) as PaperPage | undefined) ?? null;
  if (!d) return fromMemory;
  try {
    return (await d.get("paperPages", id)) ?? fromMemory;
  } catch {
    return fromMemory;
  }
}

/** The page hashes already saved for this person, to refuse the same photo twice. */
export async function pageHashes(personId: string): Promise<Set<string>> {
  const d = await db();
  const fromMemory = [...memory.paperPages.values()] as PaperPage[];
  let pages = fromMemory.filter((p) => p.personId === personId);
  if (d) {
    try {
      pages = await d.getAllFromIndex("paperPages", "byPerson", personId);
    } catch {
      // keep memory
    }
  }
  return new Set(pages.map((p) => p.hash));
}

/** Deletes a paper and all its photos. */
export async function deletePaper(paperId: string): Promise<void> {
  const d = await db();
  for (const [k, v] of memory.paperPages) if ((v as PaperPage).paperId === paperId) memory.paperPages.delete(k);
  memory.papers.delete(paperId);
  if (!d) return;
  try {
    const tx = d.transaction(["papers", "paperPages"], "readwrite");
    const keys = await tx.objectStore("paperPages").index("byPaper").getAllKeys(paperId);
    await Promise.all([...keys.map((k) => tx.objectStore("paperPages").delete(k)), tx.objectStore("papers").delete(paperId), tx.done]);
  } catch {
    // The in-memory copy is already gone.
  }
}

/** Loads every health history, skipping any record that does not match the expected shape. */
export async function loadBackgrounds(): Promise<Background[]> {
  const all = await getAll<unknown>("background");
  return all.flatMap((b) => {
    const parsed = BackgroundSchema.safeParse(b);
    return parsed.success ? [parsed.data] : [];
  });
}

export const saveBackground = (bg: Background) => put("background", BackgroundSchema.parse(bg));
export const deleteBackground = (personId: string) => remove("background", personId);

/** A small value kept under a name (cloud backup state). */
export async function loadKv<T>(key: string): Promise<T | null> {
  const d = await db();
  let raw: unknown = memory.kv.get(key);
  if (d) {
    try {
      raw = (await d.get("kv", key)) ?? raw;
    } catch {
      // fall back to memory
    }
  }
  return (raw ?? null) as T | null;
}

export const saveKv = (key: string, value: unknown) => put("kv", value, key);

/** Removes one record of one kind, for a delete that came from another phone. */
export const deleteVisitRecord = (id: string) => remove("visits", id);
export const deletePersonRecord = (id: string) => remove("people", id);

export const loadDoses = () => getAll<DoseTaken>("doses");
export const saveDose = (dose: DoseTaken) => put("doses", dose);
/** Forgets a dose marked taken by mistake (the short Undo after "Taken"). */
export const deleteDose = (key: string) => remove("doses", key);

export async function getCachedSpeech(key: string): Promise<Blob | null> {
  const d = await db();
  const fromMemory = memory.tts.get(key) as { audio: ArrayBuffer; type: string } | undefined;
  let hit = fromMemory;
  if (!hit && d) {
    try {
      hit = await d.get("tts", key);
    } catch {
      // ignore
    }
  }
  return hit ? new Blob([hit.audio], { type: hit.type }) : null;
}

export async function cacheSpeech(key: string, blob: Blob): Promise<void> {
  await put("tts", { audio: await blob.arrayBuffer(), type: blob.type, savedAt: Date.now() }, key);
}

export async function clearAll(): Promise<void> {
  for (const m of Object.values(memory)) m.clear();
  const d = await db();
  if (!d) return;
  try {
    await Promise.all(STORES.map((s) => d.clear(s)));
  } catch {
    // ignore
  }
}
