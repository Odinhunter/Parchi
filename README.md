# Parchi

*Parchi* (पर्ची) is what Indians call the doctor's prescription slip. This one
speaks.

**The problem.** Many patients in India leave the clinic with a handwritten
prescription in English and instructions explained once, out loud. Many cannot read
it, half-remember it by evening, and cannot show it to the next doctor.

**What Parchi does.** At the end of a visit, the doctor speaks a short summary of the consultation into the patient's phone for
about 20 seconds. The patient hears it read back in their own language and
confirms it by voice. Nothing is saved until they say yes. At the next visit,
any doctor can open a one-screen summary in English.

One phone holds the whole family: each person has their own card, all in the
language chosen for that phone (the phone holder is the one reading).

Built for the Scaler x Wispr Flow "India Runs on Voice" hackathon.

**Try it live:** https://ishankabra.com/parchi (open it on a phone, or press "Try with a sample family").

![The front page: Parchi, a voice health card for Indian families](docs/screenshots/landing.webp)

| Home | Read-back to confirm | Medicines by time of day |
|---|---|---|
| ![Home: family switcher, next dose and the Record a visit button](docs/screenshots/home.webp) | ![Is this right? The consultation summary read back in Hindi, with a please-check flag](docs/screenshots/readback.webp) | ![Medicines: today's doses grouped into morning and night](docs/screenshots/medicines.webp) |

## For evaluators (people and AI agents)

No API key, account or typing is needed. Everything below works in sample mode.

```bash
git clone https://github.com/Odinhunter/voice-health-card.git
cd voice-health-card
docker compose up --build
```

Then open one of these:

| Link | Opens |
|---|---|
| http://localhost:3000/app?sample=1 | **Straight into the app** with the sample family (Lakshmi, her father-in-law Ramesh, her grandson Aarav) and Lakshmi's saved visits. No clicks. |
| http://localhost:3000/ | The front page. Press **Try with a sample family** (one click) for the same result. |
| http://localhost:3000/start | Set up your own family instead: pick a language (each one greets you in its own voice), your name, then family members. |

The whole flow, in order, with what you should see:

1. **Home** shows the family row, "Lakshmi’s day", the next medicine, a "Check 1 medicine name" row and a large **Record a visit** button. The sample phone is set up in English, so every screen is English. To see it all in Hindi (or any of the eight languages), open http://localhost:3000/start, tap हिन्दी, then **Try with a sample family**.
2. Press **Record a visit**. The button flies into the dark recording screen. Without a key, a recorded doctor speaks Hindi mixed with English. The doctor holds the phone here, so these screens are in English: press **Done** to skip ahead.
3. Press **Use the sample prescription**. The app "reads" it and shows **Check Lakshmi’s visit**: problem, medicines and next step, read aloud. The doctor spoke Hindi mixed with English; the summary comes out in the phone's language. Metformin is marked "Please check" because it is illegible on the photo; nothing is filled in that was not said. The x beside a medicine removes it (with Undo); nothing is saved until "yes".
4. Press **Yes, save visit**. A short saved moment ("Saved for Lakshmi") with **Hear the summary**, the name still to check, and **Show doctor card**. The visit is saved on this browser only.
5. **Medicines** tab: Lakshmi's doses for today, grouped by time of day (gold sun for morning, indigo moon for night); the dose due now is highlighted in place. Press Taken on one; reload the page and it stays taken. The chip at the top right ("Lakshmi") switches to another family member.
6. **Records** tab: her saved visits; open one to hear it again, see the photo or play the recording. **Doctor card** tab: the one-screen summary a later doctor reads, always in English: what she takes now, with the unclear name flagged, and her two earlier visits (an acidity course, and a throat infection where her blood pressure was first noted as a little high).
   Tap **Please check** (on Medicines or on the visit) to compare the name with the prescription photo. "Yes, it matches the paper" turns it into "Checked" (Undo is in the same place). The doctor card still says the name was unclear and adds that the family checked the paper.
7. Settings (gear on Home): **Move to another phone** downloads every visit as a PDF that any doctor can read and that Parchi on another phone can import (also offered on the first set-up screen). Recordings and photos stay on the old phone.
8. Settings also has family members, screen language, remove the sample family.
9. **Health history** (the row at the bottom of Home, or a person's page): an optional interview, by voice or by tapping, that records what a new doctor needs on day one: long-term illnesses, regular medicines, reactions to medicines or food, operations and hospital stays, family illness, and a few tapped-only questions (tobacco, alcohol, pregnancy, blood group). Each topic opens with one yes/no question, so "No" takes one tap. Without a key, tap the chips or type (for example tap **Sugar (diabetes)**, **That's all**, answer "Since when?", then **Yes, correct**). Close it at any point: it saves as it goes and the hub offers **Continue**. Ramesh's history is already filled in (as told by Lakshmi): his **Doctor card** shows "Allergies: Sulfa drugs (rash)" in the header and the history in "Patient says", with who said each thing. With a key, answers can be spoken in any of the eight languages; every item the AI reads must quote the answer word for word, years are worked out in code ("10 saal se" → about 2016), and a hedge ("shayad") marks the item "Please check".
10. **Old papers** (in the health history, or **Add old papers** when the interview is done): photograph old prescriptions, test reports or hospital papers. Each photo is saved on the phone at once, then read page by page; the family checks whose paper it is, its kind and its date before the Doctor card shows it under **From reports**. Code, not the AI, reads the printed date (day first), works out high/low only from the range printed on the paper, warns when another person's first name is on the paper (families share surnames), says "name not clear" instead of guessing a medicine, and never offers a normal finding as an illness. Illnesses and medicines found on a checked paper are offered for the health history one tap at a time. Ramesh has a made-up lab report already checked: his **Doctor card** shows HbA1c 7.8 % "high for printed range" with the original one tap away. **PDFs** (a lab report forwarded on WhatsApp) work too: **Choose photo or PDF**. Each PDF page is drawn into a picture on the phone and read like a photo (the first 6 pages; a locked PDF is refused with a plain message). When the PDF has printed text, code checks each value read against it, and a value printed next to its test's name gets **Matches PDF**; a miss shows nothing, so a correct reading is never cast in doubt. Try it with `e2e/fixtures/lab-report.pdf` on Rohan. Without a key, a new photo or PDF is saved and waits to be read.
11. **The family on one phone is connected.** Relation and sex fill each other in when adding someone (Mother means Female; Mother then Male becomes Father; "Brother or sister" with Male shows as Brother), and a birthday that does not fit the relation gets a soft second look. In the interview, "Who is answering?" names the phone holder's role ("Me, Lakshmi (mother)"), and the Doctor card says it too ("family said (Lakshmi Sharma, grandmother)"). Blood relatives' own records count as family history: open Rohan's **Family health** question and it shows "Mother (Lakshmi): Sugar (diabetes), BP" from her own history; his Doctor card lists them as "Lakshmi's own record on this phone, not asked of patient". Kinship is worked out in code only through the phone holder and only when certain (never through a spouse, in-law, or the holder's brother or sister), only for a short list of illnesses that matter in a family history, and never stored, so it follows any change to her record.

12. **Tests over time.** On the **Records** tab (or **Old papers**), tap **Tests over time**. Lakshmi has three made-up lab reports from two labs (March, June, September 2026) that print the same tests differently ("Glycosylated Haemoglobin" and "HbA1c", "Fasting Blood Sugar" and "Glucose, Fasting", "Hb" in gm/dl and "Haemoglobin" in g/dL). Parchi lines them up as one test each, grouped so related tests sit together (Sugar, Kidney and salts, Cholesterol, Thyroid, Blood count). Tap **HbA1c**: a chart and three results, each opening its paper, "Lower than last time", the range printed on the reports, and the medicines saved in Parchi since the first result, with an unclear name still flagged (and a note that the app does not know when a medicine was stopped and does not say whether one changed a result). Her **Doctor card** starts **From reports** with one line per test ("HbA1c (%): 6.8 high (14 Mar 2026) → 7.3 high (20 Jun 2026) → 7.1 high (2 Sept 2026)"). An older test report is folded away only when every result on it is already on those lines and it printed nothing else (Lakshmi's stay: March has a single creatinine result, June a diagnosis). All of it is worked out on the phone from checked papers with no AI call and nothing new stored. Two names join only when a matcher (a list of about 340 tests and their Indian lab spellings) is sure; otherwise each stays on its own row, because a wrong merge is worse than a missing one. Units are never converted, high and low come only from each paper's printed range, and the words stay factual (higher, lower, same; never better or worse).

**One phone, one language.** Everything follows the language chosen at set-up (English for the sample family), for every person on the phone, because the phone holder is the one reading. Two exceptions: the screens the doctor holds (recording, photo) and the Doctor card are always English. Medicine names stay as written everywhere. Every control also carries its English name for screen readers and test tools (never shown), so searching for the English label works on any screen.

**Needs a Sarvam key** (see below), so not visible in sample mode: live speech recognition of your own voice, putting whatever language the doctor speaks into the person's language (for example Gujarati speech for someone set to Hindi, or Hindi speech for someone set to English), reading your own prescription photo, correcting by voice, and matching spoken medicine names to the list of common Indian medicines (for example "Montac FX" becomes Montek FX). The demo video shows these.

Quality checks: `npm run check` (lint, types, about 300 unit tests), `npm run build`, and `npm run e2e` (Playwright at phone size: the keyless sample visit, the direct link, onboarding, asking before a visit is discarded, and ticks that do not replay). CI runs them and builds the Docker image on every push.

## Run it

You need Docker. Then:

```bash
git clone https://github.com/Odinhunter/voice-health-card.git
cd voice-health-card
docker compose up --build
```

Open http://localhost:3000. No API key is needed.

## Try it

1. On the front page, press **Try with a sample family**. This opens the app
   with a made-up family (Lakshmi, her father-in-law Ramesh, her grandson
   Aarav) and Lakshmi's saved visits, all in English (one phone, one language).
2. Press **Record a visit**. Without a key, a recorded sample consultation plays (a
   doctor speaking Hindi mixed with English).
3. Use the sample prescription photo. The app reads the summary back in Hindi.
   One medicine name is marked "please check" because it is illegible on the
   photo.
4. Say or tap yes. Then look at **Medicines** (reminders, mark a dose taken)
   and **Doctor card** (what the next doctor sees, in English).

To set up your own family instead, press **Set up my family**: pick a
language, enter your name (the only required field), and add family members.

To use live speech, recognition and photo reading through Sarvam:

```bash
cp .env.example .env
# put your key after SARVAM_API_KEY= in .env
docker compose up --build
```

## How it works

- **Speech in, speech out:** Sarvam speech-to-text and text-to-speech, called
  only from our server. The browser never talks to Sarvam directly.
- **No invented doses:** the AI must return the exact words each value came
  from; code checks those words and drops anything they do not support
  (`src/lib/evidence.ts`). Missing details are shown as "not said".
- **Medicine list:** each spoken name is matched, in code, to a list of about
  2,100 common Indian medicines (`src/lib/server/medicines.json`, built by
  `scripts/build-medicines.ts`). Names are compared by sound, so "Montac FX"
  becomes Montek FX, but the variant (LC, FX, 650) must match exactly. When
  it is not clear which product was meant, the family picks from up to three;
  names not in the list are kept as heard and marked "Please check". The
  list holds names and salts only, never doses. Source: the
  [Indian Medicine Dataset](https://github.com/junioralive/Indian-Medicine-Dataset)
  (MIT), collected from an online pharmacy and not checked by a pharmacist.
- **Prescription photo:** medicine names are read from the paper and matched
  against what the doctor said. Unclear names are flagged for checking.
- **Phone first, always backed up:** the family profile, visits, recordings and
  photos are stored in the browser (IndexedDB), so the app keeps working when
  the internet or the backup is down. Every family's records are also backed
  up to an account (email and password, one per family) on Supabase Postgres
  in Mumbai, with row-level security per family; recordings and photos go to a
  private Supabase Storage bucket, one folder per family under the same rules,
  and open on the next phone. Creating the account shows a privacy notice
  (DPDP Act 2023) with two unticked boxes; the agreement is recorded on the
  server with the notice version, and Settings has "Delete account and
  backup", which withdraws it. A forgotten password is reset with a 6-digit
  code sent by email (needs an email sender set up in Supabase).
  Onboarding ends with creating the account; a family set up while the backup
  was unreachable is asked for one once it is back. Signing out backs up the
  last changes, then removes the records from the phone. The sample family
  needs no account. Cloud is off unless `SUPABASE_URL` and
  `SUPABASE_PUBLISHABLE_KEY` are set; without them, moving phones works with a
  records PDF instead.

## Develop

```bash
npm ci
npm run dev      # http://localhost:3000
npm run check    # lint, type check, unit tests
npm run e2e      # Playwright, phone-size, on a production build with no key
```

`npm run e2e` uses the Google Chrome installed on your machine. Elsewhere, run
`npx playwright install chromium` and set `E2E_BROWSER=chromium`.

More detail:

- [SECURITY.md](SECURITY.md): how keys and patient data are handled.
- [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md): who it is for, and the
  design system.
- [src/i18n/README.md](src/i18n/README.md): translations.

## Limits

- The screen text in languages other than English was machine-translated and
  has not been checked by native speakers yet.
- The doctor card is always in English.
- This is a prototype. It repeats what was said in a consultation and does not
  give medical advice.
