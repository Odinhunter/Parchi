import { describe, expect, it } from "vitest";
import { isMediaKey, looksLike, mediaForDeleted, mediaTypeFor, pageKey, parseMediaKey, visitAudioKey, visitPhotoKey } from "@/lib/cloud/media";
import { LoginSchema, NOTICE_VERSION, ResetFinishSchema, SignupSchema } from "@/lib/cloud/protocol";
import { isPasswordResetEnabled } from "@/lib/server/config";

describe("media keys", () => {
  it("builds and reads back each kind of key", () => {
    expect(parseMediaKey(visitAudioKey("v-1"))).toEqual({ kind: "visit-audio", visitId: "v-1" });
    expect(parseMediaKey(visitPhotoKey("v-1"))).toEqual({ kind: "visit-photo", visitId: "v-1" });
    expect(parseMediaKey(pageKey("4f1c_2", 3))).toEqual({ kind: "page", paperId: "4f1c_2", index: 3 });
  });

  it("refuses paths that could leave the family folder or name other files", () => {
    for (const bad of ["../x", "visit-audio/../a", "visit-audio/", "page/x", "page/x.123", "other/x", "visit-photo/a/b", "/visit-audio/a", "visit-audio/a b"]) {
      expect(isMediaKey(bad)).toBe(false);
    }
  });

  it("gives each key its one allowed type", () => {
    expect(mediaTypeFor(visitAudioKey("a"))).toBe("audio/wav");
    expect(mediaTypeFor(visitPhotoKey("a"))).toBe("image/jpeg");
    expect(mediaTypeFor(pageKey("a", 0))).toBe("image/jpeg");
  });

  it("checks the first bytes", () => {
    expect(looksLike("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(looksLike("image/jpeg", new TextEncoder().encode("<svg"))).toBe(false);
    const wav = new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt ");
    expect(looksLike("audio/wav", wav)).toBe(true);
    expect(looksLike("audio/wav", new TextEncoder().encode("RIFF\0\0\0\0AVI LIST"))).toBe(false);
  });

  it("lists the files that go with a deleted visit or paper", () => {
    expect(mediaForDeleted("visit", "v1")).toEqual({ exact: ["visit-audio/v1", "visit-photo/v1"], pagePrefix: null });
    expect(mediaForDeleted("paper", "p1")).toEqual({ exact: [], pagePrefix: "p1." });
    expect(mediaForDeleted("dose", "x")).toEqual({ exact: [], pagePrefix: null });
  });
});

describe("consent in sign-up and sign-in", () => {
  const creds = { email: "a@example.com", password: "long-enough" };
  const consent = { version: NOTICE_VERSION, familyPermission: true };

  it("creating an account needs the agreement to the current notice", () => {
    expect(SignupSchema.safeParse(creds).success).toBe(false);
    expect(SignupSchema.safeParse({ ...creds, consent }).success).toBe(true);
    expect(SignupSchema.safeParse({ ...creds, consent: { ...consent, version: "old" } }).success).toBe(false);
    expect(SignupSchema.safeParse({ ...creds, consent: { ...consent, familyPermission: false } }).success).toBe(false);
  });

  it("signing in may carry it", () => {
    expect(LoginSchema.safeParse(creds).success).toBe(true);
    expect(LoginSchema.safeParse({ ...creds, consent }).success).toBe(true);
  });

  it("a reset needs a numeric code", () => {
    expect(ResetFinishSchema.safeParse({ ...creds, code: "123456" }).success).toBe(true);
    expect(ResetFinishSchema.safeParse({ ...creds, code: "12ab56" }).success).toBe(false);
    expect(ResetFinishSchema.safeParse({ ...creds, code: "123" }).success).toBe(false);
  });
});

describe("password reset switch", () => {
  const cloud = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop1234" };
  it("is off unless cloud is set up and it is turned on", () => {
    expect(isPasswordResetEnabled({ ...cloud })).toBe(false);
    expect(isPasswordResetEnabled({ CLOUD_RESET_ENABLED: "true" })).toBe(false);
    expect(isPasswordResetEnabled({ ...cloud, CLOUD_RESET_ENABLED: "true" })).toBe(true);
    expect(isPasswordResetEnabled({ ...cloud, CLOUD_RESET_ENABLED: "true", CLOUD_ENABLED: "false" })).toBe(false);
  });
});
