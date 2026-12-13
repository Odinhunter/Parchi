# Security

## Reporting a problem

If you find a security issue, please report it privately through GitHub's
"Report a vulnerability" button on the Security tab of this repository,
rather than opening a public issue.

## How the app is set up

- **API keys stay on the server.** The Sarvam key is read from the
  environment when a request arrives. It is never sent to the browser, never
  written into the build, and never logged. The browser only ever talks to
  this app's own server.
- **Credits are protected.** Live API routes accept only same-origin browser
  requests, check the size and format of every upload (audio must be the exact
  16 kHz mono WAV the app records, at most 31 seconds), are rate limited per
  minute, and stop after a daily number of Sarvam calls
  (`DAILY_SARVAM_CALL_LIMIT`, default 300).
- **The AI cannot invent a dose.** Every value the AI extracts must come with
  the exact words from the transcript that support it; code checks those words
  and drops anything unsupported (`src/lib/evidence.ts`).
- **Errors say little.** API errors are short codes. Sarvam's error bodies,
  which can echo patient speech, are never logged or returned.
- **Health data lives on the phone first.** Patient records, audio and photos
  are stored in the browser on the patient's device. With a family account,
  they are also backed up to Supabase (Mumbai): records in Postgres, audio and
  photos in a private Storage bucket, both behind row-level rules that keep
  each family to its own rows and folder. Our server holds only the
  publishable key and passes on the user's own token; it stores nothing
  itself. The family agrees to a privacy notice first, and can delete the
  account and the whole backup from Settings.
  Photos of old papers are shrunk and re-encoded on the phone first, which
  strips location and other metadata, then sent one page at a time to be read.
  A PDF is opened on the phone (pdf.js, which never runs the PDF's own
  scripts); only pictures of its pages are sent, never the file.
- **Strict browser policy.** Every page sends a Content-Security-Policy with a
  fresh nonce per request, so injected markup cannot run scripts. The app
  cannot be framed by other sites, and only the microphone and camera are
  allowed, on this origin only. The one exception is `/vendor/pdfjs/`, the PDF
  reader's worker and decoders: our own copied static files, served without
  the page policy because a worker cannot carry the page's nonce.
- **Locked-down container.** The Docker image runs as a non-root user on a
  read-only filesystem, with all Linux capabilities dropped, and the port is
  bound to localhost only.
- **Pinned dependencies.** npm packages, the base image and GitHub Actions are
  pinned to exact versions. Dependabot proposes updates, and CI runs lint,
  type checks, tests, `npm audit` and a no-key Docker start on every change.

## Not medical advice

This is a hackathon prototype. It repeats what was said in a consultation and
does not give medical advice.
