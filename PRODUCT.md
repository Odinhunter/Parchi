# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
The main user is a patient in India, or a family carer (often a grown son or daughter) who manages the health of parents, a spouse or children from one phone. They own the phone. At the end of a doctor's visit they hand it to the doctor for about 20 seconds; the doctor speaks the plan. At home they use it to hear the plan again, take medicines on time, and show the next doctor what was prescribed before.

Secondary user: the doctor. First, for ~20 seconds, speaking the plan into the patient's phone. Later, a different doctor reading a one-screen English summary in a few seconds.

Many users are older, read little or not at all, speak one of eight Indian languages (English, Hindi, Bengali, Tamil, Telugu, Marathi, Odia, Gujarati), and use cheap Android phones with small screens, slow processors and patchy internet.

## Product Purpose
Turn the doctor's spoken plan into a record the patient can understand and trust, in their own language, and that any later doctor can read. About 4 in 10 doctors say half their patients bring no records to a visit. Success: the patient leaves knowing what to take and when, and the next doctor sees the history without guesswork.

## Positioning
Cross-language handover by voice: the doctor speaks once, the patient hears it back in their own language and confirms or corrects it by voice before anything is saved, and the next doctor reads it in English. A prescription photo cross-checks medicine names. Nothing is typed by the doctor.

## Operating Context
- The end of a consultation: noisy clinic, the doctor in a hurry, the phone handed across the desk.
- At home: daily medicine reminders, family members on one phone, each with their own card.
- The next visit, often a different doctor: the phone is handed over again to show the card.
- Judges of the Scaler x Wispr Flow "India Runs on Voice" hackathon run it with `docker compose up` and no API keys; the app must work in sample mode then.

## Capabilities and Constraints
- Voice in (speech-to-text) and voice out (text-to-speech) via Sarvam, called only from the server. No key: a full sample consultation with pre-recorded audio.
- Read-back and spoken confirm before saving; voice corrections; "please check" flags for unclear names and missing doses or timings.
- Prescription photo reading to cross-check medicine names.
- Data lives on the phone first (IndexedDB), so the app works through outages, and every family's records (not recordings or photos) are backed up to its account (one email and password per family) so they open on another phone. The account is made at the end of onboarding; the sample family needs none. A family profile is created on the phone in onboarding: the phone holder plus family members, each with name, relation, language and age; only the name is required.
- Strict Content Security Policy: no inline styles in server HTML, no third-party calls from the browser, self-hosted fonts.
- Never gives medical advice, never invents a dose, timing or duration. The app only repeats what was said.
- Translations are machine-made and not yet reviewed by native speakers; this must stay visible.

## Brand Commitments
Name: Parchi (पर्ची, the doctor's prescription slip). Voice: plain, warm, short sentences; no marketing tone; no medical claims.

Look (chosen by Ishan, 29 Nov 2026): the category standard, played straight and executed impeccably. A clean health app, not a themed one. Quality bar: Apple Health, Medisafe, Google Fit.

## Evidence on Hand
- Sample consultation audio and read-backs in eight languages: `public/sample/`.
- Sample prescription image: `public/sample/prescription.svg`.
- Stat (Round 1 research): about 4 in 10 doctors say half their patients bring no records.
- No real users, testimonials, clinics or partner logos exist. Do not invent any.

## Product Principles
1. Nothing is saved until the patient says yes.
2. Show doubt, never guess: unclear names and missing details are flagged for checking.
3. Voice first, words second: every key action works for someone who cannot read well.
4. One phone, one family, one language: each person has their own card; the phone's language is chosen once, because the phone holder is the one reading. (A family member on their own phone will choose their own, with the planned Family link.)
5. The doctor's 20 seconds are sacred: no typing, no forms for the doctor.

## Accessibility & Inclusion
Large text (body at least 18px) and large touch targets (at least 56px) for older users; high contrast; few choices per screen; icons and voice carry meaning alongside words; correct `lang` attributes for every script; motion that respects reduced-motion settings and stays light on cheap phones.
