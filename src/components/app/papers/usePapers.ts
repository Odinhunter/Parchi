"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, readPaperPage } from "@/lib/client/api";
import { recordDeletes } from "@/lib/client/cloud";
import * as db from "@/lib/client/db";
import { prepareImage } from "@/lib/client/image";
import { isPdf, PdfError, pdfToPages, type PdfPage } from "@/lib/client/pdf";
import { checkAgainstPdf } from "@/lib/papers/check";
import { MAX_PAGES, newPaper, pageId, type Paper, type PaperKind } from "@/lib/papers/schema";

/** Why a photo or PDF was not added. */
export type AddProblem = "duplicate" | "full" | "unreadable" | "tooMany" | "locked" | "tooBig";

/** Errors worth one quiet automatic retry; the rest go straight to "Couldn't read" with Retry. */
const RETRYABLE = new Set(["timeout", "upstream_error", "offline"]);
// Wait states that are not failures: read again later on their own.
const LATER = new Set(["key_not_set", "rate_limited"]);

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Room for another photo (about 1 MB to spare), or true when the browser cannot say. */
async function hasRoom(): Promise<boolean> {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est?.quota || est.usage === undefined) return true;
    return est.quota - est.usage > 1_000_000;
  } catch {
    return true;
  }
}

/**
 * The papers on this phone and the queue that reads them. A photo is saved
 * the moment it is taken ("waiting"), then read one page at a time, one paper
 * at a time, so a room of people adding papers stays inside the per-minute
 * limit. Reading resumes when the phone comes back online or the app is
 * opened again; a slow or failed read is retried once on its own, then waits
 * for Retry. Without live reading (no key) papers simply stay saved.
 */
export function usePapers(live: boolean, liveKnown: boolean) {
  const [papers, setPapers] = useState<Paper[]>([]);
  const [loaded, setLoaded] = useState(false);
  // Storage is blocked (private mode): photos last only until the browser closes.
  const [memoryOnly, setMemoryOnly] = useState(false);
  const papersRef = useRef<Paper[]>([]);
  const running = useRef(false);
  // Bumped to wake the queue (new photo, back online, app reopened, retry).
  const [wake, setWake] = useState(0);
  // A later wake-up (automatic retry, or after the per-minute limit); kept across renders, cleared on unmount.
  const timer = useRef<number | null>(null);
  const later = useCallback((ms: number) => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setWake((w) => w + 1), ms);
  }, []);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const apply = useCallback((next: Paper[]) => {
    papersRef.current = next;
    setPapers(next);
  }, []);

  const store = useCallback(
    async (paper: Paper) => {
      apply([...papersRef.current.filter((p) => p.id !== paper.id), paper]);
      await db.savePaper(paper);
    },
    [apply],
  );

  // Loaded by useAppData after its own start-up (which may add the sample family first).
  const reload = useCallback(async () => {
    apply(await db.loadPapers());
    setMemoryOnly(!(await db.storageWorks()));
    setLoaded(true);
  }, [apply]);

  // Venue Wi-Fi can say "online" without working, so coming back to the app also wakes the queue.
  useEffect(() => {
    const nudge = () => {
      if (document.visibilityState === "visible") setWake((w) => w + 1);
    };
    window.addEventListener("online", nudge);
    document.addEventListener("visibilitychange", nudge);
    return () => {
      window.removeEventListener("online", nudge);
      document.removeEventListener("visibilitychange", nudge);
    };
  }, []);

  // The queue: one page of one paper at a time, oldest first.
  useEffect(() => {
    if (!loaded || !liveKnown || !live || running.current) return;
    const next = [...papersRef.current].sort((a, b) => a.addedAt - b.addedAt).find((p) => p.status === "waiting" && !p.sample);
    if (!next) return;
    running.current = true;
    void (async () => {
      let paper: Paper = { ...next, status: "reading" };
      await store(paper);
      try {
        for (let i = 0; i < paper.pages; i++) {
          if (paper.pageReadings[i]) continue;
          const page = await db.loadPaperPage(pageId(paper.id, i));
          if (!page) throw new ApiError("bad_request");
          // A PDF page's numbers are also checked against the PDF's own text.
          const reading = checkAgainstPdf(await readPaperPage(page.image), page.lines);
          const pageReadings = [...paper.pageReadings];
          pageReadings[i] = reading;
          paper = { ...paper, pageReadings };
          await store(paper);
        }
        // A page with nothing found is still "read": the photo itself is useful to the doctor.
        await store({ ...paper, status: "read", failures: 0, error: null });
      } catch (err) {
        const code = err instanceof ApiError ? err.code : "upstream_error";
        const failures = paper.failures + 1;
        if (LATER.has(code)) {
          await store({ ...paper, status: "waiting", error: code });
          if (code === "rate_limited") later(60_000);
        } else if (RETRYABLE.has(code) && failures < 2) {
          await store({ ...paper, status: "waiting", failures, error: code });
          later(3_000);
        } else {
          await store({ ...paper, status: "failed", failures, error: code });
        }
      } finally {
        running.current = false;
        setWake((w) => w + 1);
      }
    })();
  }, [later, live, liveKnown, loaded, store, wake]);

  /** Saves a PDF as one paper, one page per PDF page (the first MAX_PAGES). */
  const addPdf = useCallback(
    async (personId: string, file: Blob): Promise<Paper | AddProblem> => {
      let pages: PdfPage[];
      let total: number;
      try {
        ({ pages, total } = await pdfToPages(file));
      } catch (err) {
        return err instanceof PdfError ? (err.problem === "locked" || err.problem === "tooBig" ? err.problem : "unreadable") : "unreadable";
      }
      const hashes = await Promise.all(pages.map((p) => sha256(p.image)));
      if ((await db.pageHashes(personId)).has(hashes[0])) return "duplicate";
      if (!(await hasRoom())) return "full";
      const paper: Paper = { ...newPaper(crypto.randomUUID(), personId, Date.now()), pages: pages.length, pageReadings: pages.map(() => null), pdfPages: total };
      for (const [index, page] of pages.entries()) {
        await db.savePaperPage({ id: pageId(paper.id, index), paperId: paper.id, personId, index, image: page.image, hash: hashes[index], lines: page.lines });
      }
      await store(paper);
      setWake((w) => w + 1);
      return paper;
    },
    [store],
  );

  /** Saves a new paper from one photo or PDF. Returns the paper, or why it was not added. */
  const addPaper = useCallback(
    async (personId: string, file: Blob): Promise<Paper | AddProblem> => {
      if (isPdf(file)) return addPdf(personId, file);
      let image: Blob;
      try {
        image = await prepareImage(file);
      } catch {
        return "unreadable";
      }
      const hash = await sha256(image);
      if ((await db.pageHashes(personId)).has(hash)) return "duplicate";
      if (!(await hasRoom())) return "full";
      const paper = newPaper(crypto.randomUUID(), personId, Date.now());
      await db.savePaperPage({ id: pageId(paper.id, 0), paperId: paper.id, personId, index: 0, image, hash });
      await store(paper);
      setWake((w) => w + 1);
      return paper;
    },
    [addPdf, store],
  );

  /** Adds another page to a paper; it is read, and the paper goes back to the family to check. */
  const addPage = useCallback(
    async (paperId: string, file: Blob): Promise<Paper | AddProblem> => {
      const paper = papersRef.current.find((p) => p.id === paperId);
      if (!paper) return "unreadable";
      if (paper.pages >= MAX_PAGES) return "tooMany";
      let image: Blob;
      try {
        image = await prepareImage(file);
      } catch {
        return "unreadable";
      }
      const hash = await sha256(image);
      if ((await db.pageHashes(paper.personId)).has(hash)) return "duplicate";
      if (!(await hasRoom())) return "full";
      const index = paper.pages;
      await db.savePaperPage({ id: pageId(paper.id, index), paperId: paper.id, personId: paper.personId, index, image, hash });
      const next: Paper = {
        ...paper,
        pages: index + 1,
        pageReadings: [...paper.pageReadings, null],
        status: "waiting",
        failures: 0,
        error: null,
        confirmedAt: null,
      };
      await store(next);
      setWake((w) => w + 1);
      return next;
    },
    [store],
  );

  const retry = useCallback(
    async (paperId: string) => {
      const paper = papersRef.current.find((p) => p.id === paperId);
      if (!paper) return;
      await store({ ...paper, status: "waiting", failures: 0, error: null });
      setWake((w) => w + 1);
    },
    [store],
  );

  /** The family checked it: whose it is, what kind, and the date. */
  const confirm = useCallback(
    async (paperId: string, kind: PaperKind, date: string | null) => {
      const paper = papersRef.current.find((p) => p.id === paperId);
      if (!paper) return;
      await store({ ...paper, kind, date, nameConfirmed: true, status: "confirmed", confirmedAt: Date.now() });
    },
    [store],
  );

  const remove = useCallback(
    async (paperId: string) => {
      apply(papersRef.current.filter((p) => p.id !== paperId));
      await recordDeletes([{ kind: "paper", id: paperId }]);
      await db.deletePaper(paperId);
    },
    [apply],
  );

  /** Drops a person's papers from the list (their records are deleted with the person). */
  const forget = useCallback((personId: string) => apply(papersRef.current.filter((p) => p.personId !== personId)), [apply]);

  return { papers, memoryOnly, addPaper, addPage, retry, confirm, removePaper: remove, forgetPapers: forget, reloadPapers: reload };
}
