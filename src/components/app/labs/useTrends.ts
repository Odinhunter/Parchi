"use client";

import { useEffect, useMemo, useState } from "react";
import type { Paper } from "@/lib/papers/schema";
import type { PersonTrends } from "@/lib/labs/trends";

type LabsModule = typeof import("@/lib/labs/trends");

let loaded: LabsModule | null = null;

/**
 * The trends module (matcher and catalog) loads on its own when a screen first
 * needs it, so the rest of the app never waits for it. Null until it has loaded,
 * and never loaded when `enabled` is false (no checked test results to show).
 */
export function useLabs(enabled = true): LabsModule | null {
  const [mod, setMod] = useState<LabsModule | null>(loaded);
  useEffect(() => {
    if (mod || !enabled) return;
    let live = true;
    void import("@/lib/labs/trends").then((m) => {
      loaded = m;
      if (live) setMod(m);
    });
    return () => {
      live = false;
    };
  }, [mod, enabled]);
  return mod;
}

/** One person's tests over time, worked out from their papers; null while loading. */
export function useTrends(papers: readonly Paper[], personId: string | null): PersonTrends | null {
  const any = !!personId && papers.some((p) => p.personId === personId);
  const labs = useLabs(any);
  return useMemo(() => {
    if (!any) return NONE;
    return labs && personId ? labs.buildTrends(papers, personId) : null;
  }, [any, labs, papers, personId]);
}

const NONE: PersonTrends = { series: [], loose: [], leftOut: 0 };

/** Papers the family checked that have test results: what the trends are made from. */
export function checkedTestPapers(papers: readonly Paper[], personId: string): number {
  return papers.filter((p) => p.personId === personId && p.status === "confirmed" && p.pageReadings.some((r) => (r?.tests.length ?? 0) > 0)).length;
}
