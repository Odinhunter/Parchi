import "fake-indexeddb/auto";
import { openDB } from "idb";
import { beforeEach, describe, expect, it } from "vitest";
import * as db from "@/lib/client/db";
import { addSampleFamily, createProfile, removeSampleFamily } from "@/lib/client/profile";
import { samplePlan } from "@/lib/sample";

const NAME = "voice-health-card";

async function seedVersion1(settings: unknown, visitIds: string[], sample = false) {
  const v1 = await openDB(NAME, 1, {
    upgrade(d) {
      d.createObjectStore("kv");
      d.createObjectStore("visits", { keyPath: "id" });
      d.createObjectStore("doses", { keyPath: "key" });
      d.createObjectStore("tts");
    },
  });
  await v1.put("kv", settings, "settings");
  for (const id of visitIds) {
    await v1.put("visits", {
      id,
      createdAt: 1,
      plan: samplePlan("hi-IN"),
      transcript: "",
      english: "",
      language: "hi-IN",
      audio: null,
      audioType: null,
      sample,
    });
  }
  v1.close();
}

beforeEach(async () => {
  await db.resetForTests();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
});

describe("upgrading from one patient to a family", () => {
  it("turns the old patient into the phone holder and gives them every old visit", async () => {
    await seedVersion1({ language: "ta-IN", meals: { breakfast: 480, lunch: 810, dinner: 1230 }, seeded: true, patient: { name: "Kamala", age: 70, sex: "F" } }, ["v1", "v2"]);

    const settings = await db.loadSettings();
    const people = await db.loadPeople();
    const visits = await db.loadVisits(settings.ownerId);

    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({ name: "Kamala", relation: "self", language: "ta-IN", sex: "F", sample: false });
    expect(settings).toMatchObject({ language: "ta-IN", ownerId: people[0].id, activePersonId: people[0].id, sampleFamily: false });
    expect(settings.meals.breakfast).toBe(480);
    expect(visits.map((v) => v.personId)).toEqual([people[0].id, people[0].id]);
  });

  it("names the phone holder 'Me' when there were visits but no details", async () => {
    await seedVersion1({ language: "hi-IN" }, ["v1"]);
    const people = await db.loadPeople();
    expect(people[0]?.name).toBe("Me");
  });

  it("starts onboarding again when the old app had nothing saved", async () => {
    await seedVersion1({ language: "hi-IN", seeded: false, patient: null }, []);
    const settings = await db.loadSettings();
    expect(settings.ownerId).toBeNull();
    expect(await db.loadPeople()).toHaveLength(0);
  });
});

describe("upgrading odd version 1 data", () => {
  it("drops the old sample instead of turning its made-up patient into a real person", async () => {
    await seedVersion1({ language: "hi-IN", seeded: true, patient: { name: "Sunita Sharma", age: 58, sex: "F" } }, ["sample-earlier-visit"], true);
    const settings = await db.loadSettings();
    expect(settings.ownerId).toBeNull();
    expect(settings.language).toBe("hi-IN");
    expect(await db.loadPeople()).toHaveLength(0);
    expect(await db.loadVisits(null)).toHaveLength(0);
    // Their histories and papers go with them.
    expect(await db.loadBackgrounds()).toHaveLength(0);
    expect(await db.loadPapers()).toHaveLength(0);
  });

  it("keeps the owner when there were visits but no saved settings", async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    const v1 = await openDB(NAME, 1, {
      upgrade(d) {
        d.createObjectStore("kv");
        d.createObjectStore("visits", { keyPath: "id" });
        d.createObjectStore("doses", { keyPath: "key" });
        d.createObjectStore("tts");
      },
    });
    await v1.put("visits", { id: "v1", createdAt: 1, plan: samplePlan("en-IN"), transcript: "", english: "", language: "en-IN", audio: null, audioType: null, sample: false });
    v1.close();
    const settings = await db.loadSettings();
    const people = await db.loadPeople();
    expect(people).toHaveLength(1);
    expect(settings.ownerId).toBe(people[0].id);
  });
});

describe("the family profile", () => {
  it("saves the phone holder and family from onboarding", async () => {
    const people = await createProfile(
      "hi-IN",
      { name: "Ravi", relation: "self", language: "hi-IN", age: 35, sex: "M" },
      [{ name: "Kamala", relation: "mother", language: "ta-IN", age: 70, sex: "F" }],
    );
    const settings = await db.loadSettings();
    expect(settings.ownerId).toBe(people[0].id);
    expect((await db.loadPeople()).map((p) => p.name).sort()).toEqual(["Kamala", "Ravi"]);
  });

  it("adds the sample family once, and removes it with its visits", async () => {
    await addSampleFamily("en-IN");
    await addSampleFamily("en-IN");
    expect(await db.loadPeople()).toHaveLength(4);
    expect(await db.loadBackgrounds()).toHaveLength(3);
    expect(await db.loadPapers()).toHaveLength(4); // Ramesh's report and Lakshmi's three
    expect((await db.loadSettings()).language).toBe("en-IN");
    // One phone, one language: the whole sample family uses the phone's language.
    expect((await db.loadPeople()).every((p) => p.language === "en-IN")).toBe(true);

    const next = await removeSampleFamily();
    expect(next.ownerId).toBeNull();
    expect(await db.loadPeople()).toHaveLength(0);
    expect(await db.loadVisits(null)).toHaveLength(0);
    // Their histories and papers go with them.
    expect(await db.loadBackgrounds()).toHaveLength(0);
    expect(await db.loadPapers()).toHaveLength(0);
  });

  it("deletes a person together with their visits and taken doses", async () => {
    await addSampleFamily("en-IN");
    const visits = await db.loadVisits(null);
    const theirs = visits[0];
    await db.saveDose({ key: `${theirs.id}:m:2026-11-29:morning`, takenAt: 1 });
    await db.deletePerson(theirs.personId, visits, await db.loadDoses());
    expect((await db.loadVisits(null)).some((v) => v.personId === theirs.personId)).toBe(false);
    expect(await db.loadDoses()).toHaveLength(0);
    expect((await db.loadPeople()).some((p) => p.id === theirs.personId)).toBe(false);
  });
});
