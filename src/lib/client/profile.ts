import type { LanguageCode } from "@/lib/languages";
import { makePerson, type Person, type PersonInput } from "@/lib/people";
import { samplePapers } from "@/lib/sample-papers";
import { sampleBackgrounds } from "@/lib/sample-background";
import { isSampleId, sampleFamily, SAMPLE_OWNER_ID } from "@/lib/sample-family";
import type { Settings } from "@/lib/types";
import * as db from "./db";

/**
 * The family profile, kept on this phone. There is no account and no server:
 * "signing in" is finishing onboarding on this device.
 */

export async function hasProfile(): Promise<boolean> {
  const settings = await db.loadSettings();
  return settings.ownerId !== null;
}

/** Saves the phone holder and their family, and finishes onboarding. */
export async function createProfile(language: LanguageCode, owner: PersonInput, family: PersonInput[]): Promise<Person[]> {
  const now = Date.now();
  const people = [makePerson({ ...owner, relation: "self" }, now), ...family.map((p, i) => makePerson(p, now + i + 1))];
  for (const person of people) await db.savePerson(person);
  const settings = await db.loadSettings();
  await db.saveSettings({ ...settings, language, ownerId: people[0].id, activePersonId: people[0].id });
  return people;
}

/**
 * Adds the made-up sample family (safe to repeat) and makes Lakshmi the phone
 * holder. The screens use `uiLanguage`; Lakshmi hears read-backs in `ownerLanguage`.
 */
/** The sample family, all in the phone's language (one phone, one language). */
export async function addSampleFamily(uiLanguage: LanguageCode): Promise<void> {
  const { people, visits } = sampleFamily(uiLanguage, Date.now());
  const existing = new Set((await db.loadPeople()).map((p) => p.id));
  for (const person of people) if (!existing.has(person.id)) await db.savePerson(person);
  // Visits already there (perhaps a sample the user ran again) are kept as they are.
  const savedVisits = new Set((await db.loadVisits(null)).map((v) => v.id));
  for (const visit of visits) if (!savedVisits.has(visit.id)) await db.saveVisit(visit);
  // The sample health histories, unless one is already there for that person.
  const savedHistories = new Set((await db.loadBackgrounds()).map((b) => b.personId));
  for (const history of sampleBackgrounds(Date.now())) if (!savedHistories.has(history.personId)) await db.saveBackground(history);
  // The sample lab reports (Ramesh's and Lakshmi's), each unless it is already there.
  const savedPapers = new Set((await db.loadPapers()).map((p) => p.id));
  for (const paper of samplePapers(Date.now())) if (!savedPapers.has(paper.id)) await db.savePaper(paper);
  const settings = await db.loadSettings();
  const next: Settings = {
    ...settings,
    language: settings.language ?? uiLanguage,
    ownerId: settings.ownerId ?? SAMPLE_OWNER_ID,
    activePersonId: settings.activePersonId ?? SAMPLE_OWNER_ID,
    sampleFamily: true,
  };
  await db.saveSettings(next);
}

/**
 * Removes the sample family and everything recorded for them. If the sample
 * phone holder was the only owner, onboarding starts again.
 */
export async function removeSampleFamily(): Promise<Settings> {
  const [people, visits, doses, settings] = await Promise.all([
    db.loadPeople(),
    db.loadVisits(null),
    db.loadDoses(),
    db.loadSettings(),
  ]);
  for (const person of people.filter((p) => p.sample)) await db.deletePerson(person.id, visits, doses);
  const remaining = people.filter((p) => !p.sample);
  const owner = remaining.find((p) => p.relation === "self") ?? remaining[0] ?? null;
  const ownerId = settings.ownerId && !isSampleId(settings.ownerId) ? settings.ownerId : (owner?.id ?? null);
  // Whoever was selected stays selected, unless they were part of the sample.
  const stillThere = remaining.some((p) => p.id === settings.activePersonId);
  const next: Settings = {
    ...settings,
    ownerId,
    activePersonId: stillThere ? settings.activePersonId : ownerId,
    sampleFamily: false,
  };
  await db.saveSettings(next);
  return next;
}
