/**
 * Records the health-history interview's fixed lines (questions, follow-ups,
 * "Okay", the medical-question line) in every language with Sarvam, so each
 * question plays at once, costs no live call, and works with no API key.
 * Run: npx tsx scripts/generate-interview-audio.ts
 * Lines whose text has not changed keep their audio, to save credits.
 *
 * Writes public/interview/<lang>-<n>.mp3 and src/lib/interview-audio.json
 * (which sentence each file says, per language). New files were then made
 * smaller, which speech does not mind:
 *   for f in public/interview/*.mp3; do ffmpeg -y -i "$f" -ac 1 -b:a 40k tmp.mp3 && mv tmp.mp3 "$f"; done
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strings, type StringKey } from "../src/i18n";
import { LANGUAGES, VOICE_SETTINGS, VOICES, type LanguageCode } from "../src/lib/languages";
import { loadKey, sarvamJson } from "./sarvam-script-client";

const LINES: StringKey[] = [
  ...(["conditions", "medicines", "allergies", "procedures", "family"] as const).flatMap((t) => [`hx.q.${t}`, `hx.qf.${t}`] as StringKey[]),
  "hx.more",
  "hx.anyOther",
  "hx.f.since",
  "hx.f.treatment",
  "hx.f.reaction",
  "hx.f.when",
  "hx.f.relations",
  "hx.question",
  "hx.reask",
  "say.hx.ack",
  "say.hx.done",
  "say.hx.intro",
  "say.hx.review",
];

const root = process.cwd();
const key = loadKey();

async function tts(text: string, language: LanguageCode): Promise<Buffer> {
  const voice = VOICES[language];
  const res = await sarvamJson<{ audios: string[] }>(key, "https://api.sarvam.ai/text-to-speech", {
    text,
    language_code: language,
    model: voice.model,
    speaker: voice.speaker,
    output_audio_codec: "mp3",
    speech_sample_rate: 22050,
    ...VOICE_SETTINGS,
  });
  return Buffer.from(res.audios[0], "base64");
}

async function run() {
  const outDir = path.join(root, "public/interview");
  mkdirSync(outDir, { recursive: true });
  const manifestFile = path.join(root, "src/lib/interview-audio.json");
  const old: Record<string, string> = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, "utf8")).files : {};
  const files: Record<string, string> = {};
  for (const lang of LANGUAGES) {
    const s = strings(lang.code);
    const jobs = LINES.map(async (k, i) => {
      const text = s[k];
      const id = `${lang.code}|${text}`;
      const file = `${lang.code}-${i}.mp3`;
      if (old[id] === `/interview/${file}` && existsSync(path.join(outDir, file))) {
        files[id] = old[id];
        return;
      }
      writeFileSync(path.join(outDir, file), await tts(text, lang.code));
      files[id] = `/interview/${file}`;
    });
    await Promise.all(jobs);
    console.log(`${lang.code}: ${LINES.length} lines`);
  }
  writeFileSync(manifestFile, JSON.stringify({ _meta: { generatedBy: "scripts/generate-interview-audio.ts" }, files }, null, 2) + "\n");
}

run().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
