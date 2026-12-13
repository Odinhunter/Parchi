# Parchi: notes for AI agents

A phone web app (Next.js 16) for Indian families. At the end of a doctor's
visit the doctor speaks the plan into the patient's phone; the patient hears
it read back in their own language (eight Indian languages) and confirms it
before anything is saved; the next doctor reads a one-screen English card.
One phone holds the whole family. Data stays in the browser (IndexedDB).

## Evaluating it

Start: `docker compose up --build`, then open http://localhost:3000.
No API key, account or typing is needed (sample mode).

- Fastest way in: http://localhost:3000/app?sample=1 opens the app with a
  made-up family and Lakshmi's saved visits, no clicks. Or press "Try with a sample
  family" on the front page.
- Flow: Home, then Record a visit (a recorded doctor plays; press Done to skip), then
  "Use the sample prescription", then "Check Lakshmi’s visit" (read-back), then
  "Yes, save visit", then the Medicines, Records and Doctor card tabs. The README's
  "For evaluators" section lists what each screen should show.
- One phone, one language: every screen follows the language chosen at
  set-up (English for the sample family), for every person on the phone. The
  screens the doctor holds (recording, photo, processing) and the Doctor card
  are always English. In other languages every control's accessible name also
  carries its English, e.g. "हाँ, विजिट सेव करें (Yes, save visit)", so search for the
  English word.
- Live speech, photo reading, voice correction and medicine-name matching need
  a Sarvam key in `.env`; without one those steps use bundled recordings.

## Where things are

- `src/components/app/`: the app (one state machine in `VoiceApp.tsx`, one file per screen in `views/`)
- `src/components/onboarding/`, `src/components/landing/`: set-up flow and front page
- `src/app/api/`: the only routes that call Sarvam (speech, text, photo reading); keys are read only in `src/lib/server/config.ts`
- `src/lib/evidence.ts`: every extracted value must quote the transcript or it is dropped (no invented doses)
- Health history: `src/lib/background/` (schema, word lists, quote checks, Doctor card lines), `src/lib/interview/` (the interview as a pure state machine, and answers read in code with no AI call), `src/components/app/interview/` (screens), `src/app/api/interview/turn` (reads one spoken answer), `src/app/api/interview/review` with `src/lib/background/review.ts` (the review at the end: one spoken change across every topic, checked against the words)
- Old papers: `src/lib/papers/` (schema, and the code checks on every reading: dates, names, printed ranges), `src/components/app/papers/` (screens and the reading queue), `src/lib/client/pdf.ts` (PDF pages drawn on the phone; pdf.js files copied to `public/vendor/pdfjs` by `scripts/vendor-pdfjs.mjs`), `src/app/api/papers/read` (reads one page)
- Tests over time: `src/lib/labs/` (test names matched to `catalog.json` only when sure, units compared without converting, `trends.ts` builds each person's series from checked papers at read time, `chart.ts`, `card.ts` for the Doctor card lines, `medicines.ts` for medicines saved over the same time), `src/components/app/labs/` (screens; the matcher loads on demand). The matcher's answers for 76 real lab names are pinned in `tests/fixtures/labs-golden.json`: rerun with `UPDATE_GOLDEN=1` only after checking a change is right
- `src/lib/medicine-match.ts`, `src/lib/server/medicines.json`: matching spoken names to about 2,100 common Indian medicines
- `tests/` (Vitest) and `e2e/` (Playwright); `npm run check`, `npm run build`, `npm run e2e`
- `PRODUCT.md` (who it is for and why), `DESIGN.md` (design system), `CLAUDE.md` (project rules)

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
