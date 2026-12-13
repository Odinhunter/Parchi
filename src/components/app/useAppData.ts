"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchLiveAvailable } from "@/lib/client/api";
import { sendAllMedia } from "@/lib/client/media-sync";
import { CloudError, deleteAccount as deleteCloudAccount, recordDeletes, signOut as cloudSignOut, syncNow as cloudSyncNow } from "@/lib/client/cloud";
import type { ApiErrorCode } from "@/lib/api-errors";
import { deletesForPerson } from "@/lib/cloud/sync-core";
import * as db from "@/lib/client/db";
import { addSampleFamily, hasProfile, removeSampleFamily } from "@/lib/client/profile";
import type { LanguageCode } from "@/lib/languages";
import type { Background } from "@/lib/background/schema";
import { sortPeople, type Person } from "@/lib/people";
import type { Dose } from "@/lib/schedule";
import { DEFAULT_SETTINGS, type DoseTaken, type Settings, type Visit } from "@/lib/types";
import { usePapers } from "./papers/usePapers";
import { useCloud } from "./useCloud";

/**
 * Everything the app remembers on this phone, loaded once, plus whether live
 * speech is available. Writes go to storage first, then to state.
 */
export function useAppData() {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [people, setPeople] = useState<Person[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [taken, setTaken] = useState<DoseTaken[]>([]);
  const [backgrounds, setBackgrounds] = useState<Background[]>([]);
  // Null until the server has said whether live speech is on.
  const [liveState, setLive] = useState<boolean | null>(null);
  const live = liveState === true;
  const paperQueue = usePapers(live, liveState !== null);
  const { reloadPapers, forgetPapers, papers } = paperQueue;
  // The latest settings, so two quick updates never overwrite each other.
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const applySettings = useCallback((next: Settings) => {
    settingsRef.current = next;
    setSettings(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Whether live speech is on arrives separately, so the first screen never waits on the network.
      void fetchLiveAvailable().then((isLive) => {
        if (!cancelled) setLive(isLive);
      });
      // A link ending in ?sample=1 opens the sample family straight away, for
      // demos and evaluators. It never replaces a family already on this phone.
      if (new URLSearchParams(window.location.search).get("sample") === "1") {
        if (!(await hasProfile())) await addSampleFamily("en-IN");
        window.history.replaceState(null, "", window.location.pathname);
      }
      const [s, p, d, b] = await Promise.all([db.loadSettings(), db.loadPeople(), db.loadDoses(), db.loadBackgrounds()]);
      const v = await db.loadVisits(s.ownerId);
      if (cancelled) return;
      applySettings(s);
      setPeople(sortPeople(p));
      setVisits(v);
      setTaken(d);
      setBackgrounds(b);
      await reloadPapers();
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [applySettings, reloadPapers]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const next = { ...settingsRef.current, ...patch };
      applySettings(next);
      await db.saveSettings(next);
    },
    [applySettings],
  );

  const savePerson = useCallback(async (person: Person) => {
    await db.savePerson(person);
    setPeople((ps) => sortPeople([...ps.filter((p) => p.id !== person.id), person]));
  }, []);

  /** One phone, one language: changing it changes it for everyone on this phone. */
  const setPhoneLanguage = useCallback(
    async (language: LanguageCode) => {
      await updateSettings({ language });
      const changed = people.map((p) => ({ ...p, language }));
      for (const p of changed) await db.savePerson(p);
      setPeople(sortPeople(changed));
    },
    [people, updateSettings],
  );

  const removePerson = useCallback(
    async (personId: string) => {
      await recordDeletes(deletesForPerson(personId, { visits, doses: taken, papers }));
      await db.deletePerson(personId, visits, taken);
      const gone = new Set(visits.filter((v) => v.personId === personId).map((v) => v.id));
      setVisits((vs) => vs.filter((v) => v.personId !== personId));
      setTaken((ds) => ds.filter((d) => !gone.has(d.key.split(":")[0])));
      setPeople((ps) => ps.filter((p) => p.id !== personId));
      setBackgrounds((bs) => bs.filter((b) => b.personId !== personId));
      forgetPapers(personId);
    },
    [forgetPapers, papers, taken, visits],
  );

  const dropSampleFamily = useCallback(async () => {
    const next = await removeSampleFamily();
    const [p, v, d, b] = await Promise.all([db.loadPeople(), db.loadVisits(next.ownerId), db.loadDoses(), db.loadBackgrounds()]);
    applySettings(next);
    setPeople(sortPeople(p));
    setVisits(v);
    setTaken(d);
    setBackgrounds(b);
    await reloadPapers();
    return next;
  }, [applySettings, reloadPapers]);

  /** Saves a health history (the interview saves after every change, so nothing said is lost). */
  const saveBackground = useCallback(async (bg: Background) => {
    setBackgrounds((bs) => [...bs.filter((b) => b.personId !== bg.personId), bg]);
    await db.saveBackground(bg);
  }, []);

  const deleteBackground = useCallback(async (personId: string) => {
    setBackgrounds((bs) => bs.filter((b) => b.personId !== personId));
    await recordDeletes([{ kind: "history", id: personId }]);
    await db.deleteBackground(personId);
  }, []);

  const saveVisit = useCallback(async (visit: Visit) => {
    await db.saveVisit(visit);
    setVisits((vs) => [visit, ...vs.filter((v) => v.id !== visit.id)]);
  }, []);

  /**
   * Marks an unclear medicine name as checked against the paper (or undoes it).
   * Only that one field changes; the visit keeps its place in the list.
   */
  const setNameChecked = useCallback(
    async (visitId: string, medicineId: string, checked: boolean) => {
      const visit = visits.find((v) => v.id === visitId);
      if (!visit) return;
      const medicines = visit.plan.medicines.map((m) => {
        if (m.id !== medicineId) return m;
        const { checkedAt: _old, ...rest } = m;
        void _old;
        return checked ? { ...rest, checkedAt: Date.now() } : rest;
      });
      const next = { ...visit, plan: { ...visit.plan, medicines } };
      await db.saveVisit(next);
      setVisits((vs) => vs.map((v) => (v.id === visitId ? next : v)));
    },
    [visits],
  );

  // Doses marked taken in the last moment: only these get the drawn tick, so
  // reopening Medicines does not replay it on every dose taken earlier.
  const justTaken = useRef(new Set<string>());
  const isJustTaken = useCallback((key: string) => justTaken.current.has(key), []);

  const markTaken = useCallback(async (dose: Dose) => {
    justTaken.current.add(dose.key);
    window.setTimeout(() => justTaken.current.delete(dose.key), 1500);
    const record = { key: dose.key, takenAt: Date.now() };
    await db.saveDose(record);
    setTaken((ds) => [...ds.filter((x) => x.key !== dose.key), record]);
  }, []);

  const unmarkTaken = useCallback(async (key: string) => {
    justTaken.current.delete(key);
    await recordDeletes([{ kind: "dose", id: key }]);
    await db.deleteDose(key);
    setTaken((ds) => ds.filter((x) => x.key !== key));
  }, []);

  const clearEverything = useCallback(async () => {
    // Signed out first, so an empty phone is not filled again from the backup. The backup itself is kept.
    await cloudSignOut();
    await db.clearAll();
    applySettings(DEFAULT_SETTINGS);
    setPeople([]);
    setVisits([]);
    setTaken([]);
    setBackgrounds([]);
    await reloadPapers();
  }, [applySettings, reloadPapers]);

  /**
   * Signing out of the family's account: the last changes are backed up first,
   * then the family's records leave this phone (they stay in the account), so
   * the next person to use the phone does not see them. If the backup cannot
   * finish, nothing is removed and the phone stays signed in.
   */
  const signOutAndClear = useCallback(async (): Promise<ApiErrorCode | null> => {
    const synced = await cloudSyncNow();
    if (!synced.ok) return synced.needsChoice ? "upstream_error" : synced.code;
    // Photos and recordings too: once the phone is cleared, unsent ones would be lost.
    try {
      if ((await sendAllMedia()) > 0) return "upstream_error";
    } catch (err) {
      return err instanceof CloudError ? err.code : "upstream_error";
    }
    await clearEverything();
    return null;
  }, [clearEverything]);

  /**
   * Deletes the account and its whole backup (withdrawing consent), then
   * clears this phone, since a family's records need an account.
   */
  const deleteAccountAndClear = useCallback(async (): Promise<ApiErrorCode | null> => {
    const code = await deleteCloudAccount();
    if (code) return code;
    await clearEverything();
    return null;
  }, [clearEverything]);

  /** Reads everything again from this phone's storage (after records arrived from the backup). */
  const reloadAll = useCallback(async () => {
    const s = await db.loadSettings();
    const [p, v, d, b] = await Promise.all([db.loadPeople(), db.loadVisits(s.ownerId), db.loadDoses(), db.loadBackgrounds()]);
    applySettings(s);
    setPeople(sortPeople(p));
    setVisits(v);
    setTaken(d);
    setBackgrounds(b);
    await reloadPapers();
  }, [applySettings, reloadPapers]);

  const changeSignal = useMemo(
    () => [settings, people, visits, taken, backgrounds, papers],
    [settings, people, visits, taken, backgrounds, papers],
  );
  const cloud = useCloud(reloadAll, changeSignal);

  const owner = useMemo(() => people.find((p) => p.id === settings.ownerId) ?? null, [people, settings.ownerId]);
  const activePerson = useMemo(
    () => people.find((p) => p.id === settings.activePersonId) ?? owner ?? people[0] ?? null,
    [owner, people, settings.activePersonId],
  );

  return {
    ready,
    settings,
    people,
    setPhoneLanguage,
    visits,
    taken,
    backgrounds,
    saveBackground,
    ...paperQueue,
    deleteBackground,
    live,
    liveKnown: liveState !== null,
    setLive,
    owner,
    activePerson,
    updateSettings,
    savePerson,
    removePerson,
    dropSampleFamily,
    saveVisit,
    setNameChecked,
    markTaken,
    unmarkTaken,
    isJustTaken,
    clearEverything,
    signOutAndClear,
    deleteAccountAndClear,
    cloud,
  };
}

export type AppData = ReturnType<typeof useAppData>;
