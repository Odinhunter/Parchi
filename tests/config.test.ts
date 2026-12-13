import { describe, expect, it } from "vitest";
import { isSarvamConfigured, readSarvamKey, readCloudConfig } from "@/lib/server/config";

const env = (value?: string) => ({ SARVAM_API_KEY: value });

describe("readSarvamKey", () => {
  it("treats a missing or empty key as not set", () => {
    expect(readSarvamKey(env())).toBeNull();
    expect(readSarvamKey(env(""))).toBeNull();
    expect(readSarvamKey(env("   "))).toBeNull();
  });

  it("treats placeholders and malformed values as not set", () => {
    expect(readSarvamKey(env("your-sarvam-api-key"))).toBeNull();
    expect(readSarvamKey(env("short"))).toBeNull();
    expect(readSarvamKey(env("a key with spaces in the middle"))).toBeNull();
  });

  it("accepts a plausible key and trims surrounding whitespace", () => {
    expect(readSarvamKey(env("  fake-test-key-0000000000  "))).toBe("fake-test-key-0000000000");
    expect(isSarvamConfigured(env("fake-test-key-0000000000"))).toBe(true);
  });
});

describe("readCloudConfig", () => {
  const ok = { SUPABASE_URL: "https://abc.supabase.co/", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop" };

  it("needs both the address and the publishable key", () => {
    expect(readCloudConfig(ok)).toEqual({ url: "https://abc.supabase.co", key: ok.SUPABASE_PUBLISHABLE_KEY });
    expect(readCloudConfig({ SUPABASE_URL: ok.SUPABASE_URL })).toBeNull();
    expect(readCloudConfig({ SUPABASE_PUBLISHABLE_KEY: ok.SUPABASE_PUBLISHABLE_KEY })).toBeNull();
    expect(readCloudConfig({})).toBeNull();
  });

  it("refuses a plain-http address (except on this computer) and placeholder keys", () => {
    expect(readCloudConfig({ ...ok, SUPABASE_URL: "http://abc.supabase.co" })).toBeNull();
    expect(readCloudConfig({ ...ok, SUPABASE_URL: "http://127.0.0.1:54321" })).not.toBeNull();
    expect(readCloudConfig({ ...ok, SUPABASE_URL: "not a url" })).toBeNull();
    expect(readCloudConfig({ ...ok, SUPABASE_PUBLISHABLE_KEY: "changeme" })).toBeNull();
  });

  it("CLOUD_ENABLED=false switches it off", () => {
    expect(readCloudConfig({ ...ok, CLOUD_ENABLED: "false" })).toBeNull();
    expect(readCloudConfig({ ...ok, CLOUD_ENABLED: "true" })).not.toBeNull();
  });
});
