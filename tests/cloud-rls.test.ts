import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The database's row rules, tested against the real Supabase project with two
 * real accounts. These go straight to Supabase with the publishable key, the
 * way an attacker could, not through our server: the rules alone must keep
 * families apart.
 *
 * Opt-in, because it creates two throwaway accounts (@example.com) on each run:
 *   CLOUD_RLS_TEST=on npx vitest run tests/cloud-rls.test.ts
 * Needs SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (environment or .env.local).
 */

try {
  process.loadEnvFile(".env.local");
} catch {
  // no file: rely on the environment
}
const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const enabled = Boolean(URL_ && KEY) && process.env.CLOUD_RLS_TEST === "on";

const fresh = () =>
  createClient(URL_!, KEY!, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

async function account(tag: string): Promise<{ db: SupabaseClient; family: string; userId: string }> {
  const db = fresh();
  const email = `parchi.rls.${tag}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@example.com`;
  const { data, error } = await db.auth.signUp({ email, password: "rls-test-password-1" });
  if (error || !data.session) throw new Error(`sign-up failed: ${error?.code ?? "no session"}`);
  const family = await db.rpc("ensure_family");
  if (family.error) throw new Error(`ensure_family failed: ${family.error.code}`);
  return { db, family: family.data as string, userId: data.session.user.id };
}

const person = (id: string, name: string) => ({
  kind: "person",
  id,
  patient_id: id,
  occurred_at: new Date().toISOString(),
  record: { id, name, relation: "self", language: "en-IN", birthYear: 1970, sex: "F", createdAt: 1, sample: false },
});

const visit = (id: string, personId: string) => ({
  kind: "visit",
  id,
  patient_id: personId,
  occurred_at: new Date().toISOString(),
  record: {
    id,
    personId,
    createdAt: 1,
    transcript: "x",
    english: "x",
    language: "en-IN",
    sample: false,
    plan: {
      forWhom: "self",
      speaker: "doctor",
      problem: "Fever",
      problemLocal: null,
      nextStep: null,
      nextStepLocal: null,
      medicines: [{ id: "m1", name: "Dolo 650", strength: "650 mg", timing: ["night"], food: "after_food", days: 3, nameStatus: "unverified" }],
    },
  },
});

describe.skipIf(!enabled)("cloud row rules (live Supabase)", () => {
  let a: Awaited<ReturnType<typeof account>>;
  let b: Awaited<ReturnType<typeof account>>;

  beforeAll(async () => {
    a = await account("a");
    b = await account("b");
    const pushed = await a.db.rpc("push_changes", {
      p_family: a.family,
      p_upserts: [person("pa", "Family A"), visit("va", "pa")],
      p_deletes: [],
      p_confirm: false,
    });
    expect(pushed.error).toBeNull();
  }, 60_000);

  // Stored files are not removed by deleting the test users in SQL: remove them here.
  afterAll(async () => {
    await a?.db.storage.from("media").remove([`${a.family}/visit-photo/va`]);
  });

  it("ensure_family is safe to call twice", async () => {
    const again = await a.db.rpc("ensure_family");
    expect(again.data).toBe(a.family);
  });

  it("A reads its own records and the relational views", async () => {
    const { data } = await a.db.from("records").select("kind,id").eq("family_id", a.family);
    expect(data?.map((r) => r.id).sort()).toEqual(["pa", "va"]);
    const orders = await a.db.from("medication_orders").select("name,timing,days");
    expect(orders.data).toEqual([{ name: "Dolo 650", timing: ["night"], days: 3 }]);
  });

  it("B cannot read A's records, views, family or membership", async () => {
    expect((await b.db.from("records").select("id").eq("family_id", a.family)).data).toEqual([]);
    expect((await b.db.from("records").select("id")).data).toEqual([]);
    expect((await b.db.from("patients").select("name")).data).toEqual([]);
    expect((await b.db.from("medication_orders").select("name")).data).toEqual([]);
    expect((await b.db.from("families").select("id").eq("id", a.family)).data).toEqual([]);
    expect((await b.db.from("family_members").select("user_id").eq("family_id", a.family)).data).toEqual([]);
    const pulled = await b.db.rpc("pull_changes", { p_family: a.family, p_since: null, p_after_at: null, p_after_kind: null, p_after_id: null, p_limit: 200 });
    expect(pulled.data ?? []).toEqual([]);
  });

  it("B cannot write into A's family", async () => {
    const viaFunction = await b.db.rpc("push_changes", { p_family: a.family, p_upserts: [person("pb", "Intruder")], p_deletes: [], p_confirm: false });
    expect(viaFunction.error).not.toBeNull();
    const direct = await b.db.from("records").insert({ family_id: a.family, ...person("pb2", "Intruder") });
    expect(direct.error).not.toBeNull();
    const overwrite = await b.db.from("records").update({ record: person("pa", "Hacked").record }).eq("family_id", a.family).select();
    expect(overwrite.data ?? []).toEqual([]);
    const moveIn = await b.db.from("records").update({ family_id: a.family }).eq("family_id", b.family).select();
    expect(moveIn.data ?? []).toEqual([]);
    const deleteViaFunction = await b.db.rpc("push_changes", { p_family: a.family, p_upserts: [], p_deletes: [{ kind: "person", id: "pa" }], p_confirm: false });
    expect(deleteViaFunction.error).not.toBeNull();
    const still = await a.db.from("records").select("record").eq("id", "pa").single();
    expect((still.data?.record as { name: string }).name).toBe("Family A");
  });

  it("B cannot add itself to A's family or create families directly", async () => {
    const join = await b.db.from("family_members").insert({ family_id: a.family, user_id: b.userId, role: "owner" });
    expect(join.error).not.toBeNull();
    const make = await b.db.from("families").insert({ owner_user_id: b.userId });
    expect(make.error).not.toBeNull();
  });

  it("without signing in, nothing is readable or callable", async () => {
    const anon = fresh();
    expect((await anon.from("records").select("id")).error).not.toBeNull();
    expect((await anon.rpc("ensure_family")).error).not.toBeNull();
    expect((await anon.rpc("push_changes", { p_family: a.family, p_upserts: [], p_deletes: [], p_confirm: false })).error).not.toBeNull();
  });

  it("refuses more than 20 deletes at once unless confirmed", async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ kind: "visit", id: `gone-${i}` }));
    const refused = await a.db.rpc("push_changes", { p_family: a.family, p_upserts: [], p_deletes: many, p_confirm: false });
    expect(refused.error?.hint).toBe("too_many_deletes");
    const doses = Array.from({ length: 30 }, (_, i) => ({ kind: "dose", id: `v:m:2026-12-13:${i}` }));
    const doseUndos = await a.db.rpc("push_changes", { p_family: a.family, p_upserts: [], p_deletes: doses, p_confirm: false });
    expect(doseUndos.error).toBeNull();
  });

  it("a deleted record stays deleted; a dose can be taken again", async () => {
    await a.db.rpc("push_changes", { p_family: a.family, p_upserts: [], p_deletes: [{ kind: "visit", id: "va" }], p_confirm: false });
    await a.db.rpc("push_changes", { p_family: a.family, p_upserts: [visit("va", "pa")], p_deletes: [], p_confirm: false });
    const v = await a.db.from("records").select("deleted_at,record").eq("kind", "visit").eq("id", "va").single();
    expect(v.data?.deleted_at).not.toBeNull();
    expect(v.data?.record).toBeNull();

    const dose = { kind: "dose", id: "va:m1:2026-12-13:night", patient_id: "pa", occurred_at: new Date().toISOString(), record: { key: "va:m1:2026-12-13:night", takenAt: 1 } };
    await a.db.rpc("push_changes", { p_family: a.family, p_upserts: [dose], p_deletes: [], p_confirm: false });
    await a.db.rpc("push_changes", { p_family: a.family, p_upserts: [], p_deletes: [{ kind: "dose", id: dose.id }], p_confirm: false });
    await a.db.rpc("push_changes", { p_family: a.family, p_upserts: [dose], p_deletes: [], p_confirm: false });
    const d = await a.db.from("records").select("deleted_at").eq("kind", "dose").eq("id", dose.id).single();
    expect(d.data?.deleted_at).toBeNull();
  });

  // Photos and recordings: the "media" bucket, one folder per family.
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

  it("A stores and reads a photo in its own folder", async () => {
    const up = await a.db.storage.from("media").upload(`${a.family}/visit-photo/va`, jpeg, { contentType: "image/jpeg", upsert: true });
    expect(up.error).toBeNull();
    const down = await a.db.storage.from("media").download(`${a.family}/visit-photo/va`);
    expect(down.error).toBeNull();
    const listed = await a.db.storage.from("media").list(`${a.family}/visit-photo`);
    expect(listed.data?.map((f) => f.name)).toEqual(["va"]);
  });

  it("B cannot read, list, overwrite or delete A's files, or write into A's folder", async () => {
    expect((await b.db.storage.from("media").download(`${a.family}/visit-photo/va`)).error).not.toBeNull();
    expect((await b.db.storage.from("media").list(`${a.family}/visit-photo`)).data ?? []).toEqual([]);
    expect((await b.db.storage.from("media").upload(`${a.family}/visit-photo/va`, jpeg, { contentType: "image/jpeg", upsert: true })).error).not.toBeNull();
    expect((await b.db.storage.from("media").upload(`${a.family}/visit-photo/new`, jpeg, { contentType: "image/jpeg" })).error).not.toBeNull();
    await b.db.storage.from("media").remove([`${a.family}/visit-photo/va`]);
    expect((await a.db.storage.from("media").download(`${a.family}/visit-photo/va`)).error).toBeNull();
    // Paths outside any family folder are refused too.
    expect((await b.db.storage.from("media").upload(`not-a-family/x`, jpeg, { contentType: "image/jpeg" })).error).not.toBeNull();
  });

  it("without signing in, files are out of reach", async () => {
    expect((await fresh().storage.from("media").download(`${a.family}/visit-photo/va`)).error).not.toBeNull();
  });

  it("the bucket refuses other file types", async () => {
    const html = new TextEncoder().encode("<html></html>");
    expect((await a.db.storage.from("media").upload(`${a.family}/visit-photo/h`, html, { contentType: "text/html" })).error).not.toBeNull();
  });

  // Consent: recorded for the caller only; nobody else's is visible.
  it("records consent for the caller and reports it", async () => {
    expect((await a.db.rpc("has_consent", { p_version: "rls-test" })).data).toBe(false);
    expect((await a.db.rpc("record_consent", { p_version: "rls-test" })).error).toBeNull();
    expect((await a.db.rpc("has_consent", { p_version: "rls-test" })).data).toBe(true);
    expect((await b.db.rpc("has_consent", { p_version: "rls-test" })).data).toBe(false);
    const start = await a.db.rpc("sync_start", { p_version: "rls-test" });
    expect(start.data).toEqual([{ family_id: a.family, consented: true }]);
    expect((await b.db.from("consents").select("user_id")).data).toEqual([]);
    expect((await b.db.from("consents").insert({ user_id: a.userId, notice_version: "x", family_permission: true })).error).not.toBeNull();
  });

  it("delete_my_account removes only the caller, with the family's records", async () => {
    await b.db.rpc("push_changes", { p_family: b.family, p_upserts: [person("pb", "Family B")], p_deletes: [], p_confirm: false });
    expect((await b.db.rpc("delete_my_account")).error).toBeNull();
    // A is untouched.
    expect((await a.db.from("records").select("id").eq("id", "pa")).data).toHaveLength(1);
    // B's session no longer works for anything.
    expect((await b.db.rpc("ensure_family")).error).not.toBeNull();
  });
});
