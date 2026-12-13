"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiErrorCode } from "@/lib/api-errors";
import { cloudAvailable, loadCloudState, sendConsent, signIn, signOut, syncNow, type SignInMode } from "@/lib/client/cloud";
import type { Consent } from "@/lib/cloud/protocol";
import { countWaitingMedia, syncMedia } from "@/lib/client/media-sync";

/**
 * Cloud backup state for the screens. What it shows is always true:
 * "Backed up" only after the server said the changes were saved.
 */
export type CloudStatus =
  | { name: "off" } // this server has no cloud backup
  | { name: "signedOut"; message: "signedOutRemote" | null }
  | { name: "syncing"; email: string }
  | { name: "backedUp"; email: string; at: number }
  | { name: "failed"; email: string; code: ApiErrorCode }
  | { name: "needsChoice"; email: string }
  | { name: "needsConsent"; email: string }; // signed in, but has not agreed to the current privacy notice

/** How long after a change on this phone to send it. */
const DEBOUNCE_MS = 3000;

export function useCloud(onChanged: () => Promise<void>, changeSignal: unknown) {
  const [status, setStatusState] = useState<CloudStatus>({ name: "off" });
  // The latest status for timers and events (set together with the state, never during render).
  const statusRef = useRef<CloudStatus>({ name: "off" });
  const setStatus = useCallback((next: CloudStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  // Photos and recordings still to send; null until known.
  const [mediaWaiting, setMediaWaiting] = useState<number | null>(null);
  const mediaRunning = useRef(false);

  /** Photos and recordings, after the records: never holds up the records' status. */
  const runMedia = useCallback(async () => {
    if (mediaRunning.current) return;
    mediaRunning.current = true;
    try {
      for (let pass = 0; pass < 20; pass++) {
        const { waiting, received } = await syncMedia();
        if (received > 0) await onChangedRef.current();
        setMediaWaiting(waiting);
        if (waiting === 0 && received === 0) break;
      }
    } catch {
      // Tried again on the next sync; the count shows what is still waiting.
      setMediaWaiting(await countWaitingMedia().catch(() => null));
    } finally {
      mediaRunning.current = false;
    }
  }, []);

  const run = useCallback(async (options: { replaceLocal?: boolean } = {}) => {
    const state = await loadCloudState();
    if (!state.email) return;
    setStatus({ name: "syncing", email: state.email });
    const outcome = await syncNow(options);
    if (outcome.ok) {
      if (outcome.changed) await onChangedRef.current();
      setStatus({ name: "backedUp", email: state.email, at: Date.now() });
      void runMedia();
    } else if (outcome.needsChoice) {
      setStatus({ name: "needsChoice", email: state.email });
    } else if (outcome.signedOut) {
      setStatus({ name: "signedOut", message: "signedOutRemote" });
    } else if (outcome.code === "consent_needed") {
      setStatus({ name: "needsConsent", email: state.email });
    } else {
      setStatus({ name: "failed", email: state.email, code: outcome.code });
    }
  }, [setStatus, runMedia]);

  // On open: is cloud set up here, and is this phone signed in?
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!(await cloudAvailable()) || cancelled) return;
      const state = await loadCloudState();
      if (cancelled) return;
      if (!state.email) {
        setStatus({ name: "signedOut", message: null });
        return;
      }
      setStatus(state.lastSyncedAt ? { name: "backedUp", email: state.email, at: state.lastSyncedAt } : { name: "syncing", email: state.email });
      await run();
    })();
    return () => {
      cancelled = true;
    };
  }, [run, setStatus]);

  // A few seconds after anything changes on this phone, while signed in.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const s = statusRef.current.name;
    if (s !== "backedUp" && s !== "failed") return;
    const timer = window.setTimeout(() => void run(), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [changeSignal, run]);

  // Coming back to the app: fetch what the other phone changed.
  useEffect(() => {
    const onVisible = () => {
      const s = statusRef.current.name;
      if (document.visibilityState === "visible" && (s === "backedUp" || s === "failed")) void run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [run]);

  const signInAndSync = useCallback(
    async (mode: SignInMode, email: string, password: string, consent: Consent | null, resetCode?: string): Promise<ApiErrorCode | null> => {
      const result = await signIn(mode, email, password, consent, resetCode);
      if (!result.ok) return result.code;
      await run();
      return null;
    },
    [run],
  );

  const replaceWithBackup = useCallback(() => run({ replaceLocal: true }), [run]);

  /** Agrees to the privacy notice for the signed-in account, then syncs. */
  const agree = useCallback(
    async (consent: Consent): Promise<ApiErrorCode | null> => {
      const code = await sendConsent(consent);
      if (code) return code;
      await run();
      return null;
    },
    [run],
  );

  const signOutHere = useCallback(async () => {
    await signOut();
    setStatus({ name: "signedOut", message: null });
  }, [setStatus]);

  return { status, mediaWaiting, syncNow: run, signIn: signInAndSync, replaceWithBackup, signOut: signOutHere, agree };
}
