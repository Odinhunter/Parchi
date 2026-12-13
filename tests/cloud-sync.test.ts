import { describe, expect, it } from "vitest";
import { parseRecord, SyncRequestSchema, type Pulled } from "@/lib/cloud/protocol";
import {
  changedSince,
  decideFirstSync,
  deletesForPerson,
  deletesNeedConfirm,
  fingerprint,
  mergeDeletes,
  recordKey,
  stableStringify,
  toUpserts,
  type LocalSnapshot,
} from "@/lib/cloud/sync-core";
import { sampleFamily } from "@/lib/sample-family";
import { samplePapers } from "@/lib/sample-papers";
import { DEFAULT_SETTINGS } from "@/lib/types";

const now = Date.UTC(2026, 11, 13);
const { people, visits } = sampleFamily("en-IN", now);
const papers = samplePapers(now);

function local(overrides: Partial<LocalSnapshot> = {}): LocalSnapshot {
  return {
    settings: { ...DEFAULT_SETTINGS, ownerId: people[0].id, activePersonId: people[0].id, language: "en-IN", sampleFamily: true },
    people,
    visits,
    doses: [{ key: `${visits[0].id}:${visits[0].plan.medicines[0].id}:2026-12-13:night`, takenAt: now }],
    papers,
    backgrounds: [],
    ...overrides,
  };
}

const pulled = (kind: Pulled["kind"], id: string, deleted = false): Pulled => ({
  kind,
  id,
  record: {},
  deleted,
  updatedAt: "2026-12-13T06:00:00.000000+00:00",
});

describe("what goes to the backup", () => {
  it("sends people, visits, doses, settings and only confirmed papers, all valid", () => {
    const ups = toUpserts(local());
    const kinds = new Set(ups.map((u) => u.kind));
    expect(kinds).toEqual(new Set(["settings", "person", "visit", "dose", ...(papers.some((p) => p.status === "confirmed") ? ["paper"] : [])]));
    expect(ups.filter((u) => u.kind === "person")).toHaveLength(people.length);
    const unconfirmed = papers.filter((p) => p.status !== "confirmed").map((p) => p.id);
    expect(ups.some((u) => u.kind === "paper" && unconfirmed.includes(u.id))).toBe(false);
    for (const u of ups) expect(parseRecord(u.kind, u.id, u.record)).not.toBeNull();
    // The whole batch passes the server's request check.
    expect(SyncRequestSchema.safeParse({ upserts: ups.slice(0, 200), deletes: [], confirm: false, since: null, after: null }).success).toBe(true);
  });

  it("never sends recordings or photos", () => {
    const withMedia = visits.map((v) => ({ ...v, audio: new ArrayBuffer(8), audioType: "audio/wav", photo: new ArrayBuffer(8), photoType: "image/jpeg" }));
    for (const u of toUpserts(local({ visits: withMedia })).filter((x) => x.kind === "visit")) {
      const r = u.record as Record<string, unknown>;
      expect(r.audio).toBeUndefined();
      expect(r.photo).toBeUndefined();
    }
  });

  it("files each dose under the person whose visit it came from", () => {
    const dose = toUpserts(local()).find((u) => u.kind === "dose");
    expect(dose?.patientId).toBe(visits[0].personId);
  });

  it("drops a record that does not match its schema instead of sending it", () => {
    const broken = { ...people[0], name: "" };
    expect(toUpserts(local({ people: [broken] })).some((u) => u.kind === "person")).toBe(false);
  });
});

describe("only changes are sent", () => {
  it("fingerprints ignore key order and catch real edits", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
    expect(fingerprint({ a: 1, b: 2 })).toBe(fingerprint({ b: 2, a: 1 }));
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }));
  });

  it("sends nothing the second time, and only the edited record after an edit", () => {
    const ups = toUpserts(local());
    const sent = Object.fromEntries(ups.map((u) => [recordKey(u.kind, u.id), fingerprint(u.record)]));
    expect(changedSince(ups, sent)).toEqual([]);
    const edited = people.map((p, i) => (i === 1 ? { ...p, name: "Ramesh S." } : p));
    const changes = changedSince(toUpserts(local({ people: edited })), sent);
    expect(changes.map((c) => c.id)).toEqual([people[1].id]);
  });
});

describe("deletes", () => {
  it("deleting a person removes their visits, doses, papers and history too", () => {
    const owner = people[0].id;
    const d = deletesForPerson(owner, local());
    expect(d[0]).toEqual({ kind: "person", id: owner });
    expect(d.filter((x) => x.kind === "visit").map((x) => x.id).sort()).toEqual(visits.filter((v) => v.personId === owner).map((v) => v.id).sort());
    expect(d).toContainEqual({ kind: "history", id: owner });
    expect(d.filter((x) => x.kind === "paper").length).toBe(papers.filter((p) => p.personId === owner).length);
  });

  it("the waiting list keeps each delete once", () => {
    const list = mergeDeletes([{ kind: "dose", id: "a" }], [{ kind: "dose", id: "a" }, { kind: "visit", id: "a" }]);
    expect(list).toEqual([{ kind: "dose", id: "a" }, { kind: "visit", id: "a" }]);
  });

  it("only a person delete lifts the database's delete brake", () => {
    expect(deletesNeedConfirm([{ kind: "visit", id: "x" }])).toBe(false);
    expect(deletesNeedConfirm([{ kind: "person", id: "x" }])).toBe(true);
  });
});

describe("first sign-in on a phone", () => {
  const real = [{ ...people[0], id: "me", sample: false }];

  it("uploads when the backup is empty (or holds only deletes)", () => {
    expect(decideFirstSync(real, [])).toBe("upload");
    expect(decideFirstSync(real, [pulled("person", "old", true)])).toBe("upload");
  });

  it("replaces a phone that has nothing of its own (empty, or only the sample family)", () => {
    expect(decideFirstSync([], [pulled("person", "me")])).toBe("replace");
    expect(decideFirstSync(people, [pulled("person", "me")])).toBe("replace");
  });

  it("merges when this phone's people are already in the backup (signing in again)", () => {
    expect(decideFirstSync(real, [pulled("person", "me"), pulled("visit", "v")])).toBe("merge");
  });

  it("asks before two different families would mix", () => {
    expect(decideFirstSync(real, [pulled("person", "someone-else")])).toBe("ask");
  });
});
