import { z } from "zod";
import { LANGUAGE_CODES } from "./languages";
import { PersonSchema, type Person } from "./people";
import { PlanSchema, sortTimings, type Medicine } from "./plan";
import type { DoseTaken, Settings, Visit } from "./types";

/**
 * Moving records to another phone.
 *
 * One file does both jobs: a PDF summary anyone can read or show a doctor, with
 * an exact copy of the records inside it that Parchi on another phone reads
 * back. Recordings and photos are left out, so the file stays small.
 */

export const RECORDS_FORMAT = "parchi-records";
const BEGIN = "%PARCHI-DATA-BEGIN";
const END = "%PARCHI-DATA-END";
/** Larger files are refused before they are read. */
export const MAX_RECORDS_FILE_BYTES = 10 * 1024 * 1024;

export const VisitRecordSchema = z.object({
  id: z.string().min(1).max(64),
  personId: z.string().min(1).max(64),
  createdAt: z.number().finite(),
  plan: PlanSchema,
  transcript: z.string().max(20000),
  english: z.string().max(20000),
  language: z.enum(LANGUAGE_CODES),
  sample: z.boolean(),
  // Only the app's own bundled sample files, never an outside address.
  audioUrl: z.string().regex(/^\/sample\/[\w.-]+$/).optional(),
  photoUrl: z.string().regex(/^\/sample\/[\w.-]+$/).optional(),
});

export const DoseSchema = z.object({ key: z.string().min(1).max(200), takenAt: z.number().finite() });

export const RecordsSchema = z.object({
  format: z.literal(RECORDS_FORMAT),
  version: z.literal(1),
  exportedAt: z.number().finite(),
  ownerId: z.string().min(1).max(64).nullable(),
  language: z.enum(LANGUAGE_CODES).nullable(),
  people: z.array(PersonSchema).max(50),
  visits: z.array(VisitRecordSchema).max(2000),
  doses: z.array(DoseSchema).max(100000),
});
export type Records = z.infer<typeof RecordsSchema>;

/** What goes in the file: everything except recordings and photos. */
export function toRecords(settings: Settings, people: Person[], visits: Visit[], doses: DoseTaken[], now: number): Records {
  return {
    format: RECORDS_FORMAT,
    version: 1,
    exportedAt: now,
    ownerId: settings.ownerId,
    language: settings.language,
    people,
    visits: visits.map((v) => ({
      id: v.id,
      personId: v.personId,
      createdAt: v.createdAt,
      plan: v.plan,
      transcript: v.transcript,
      english: v.english,
      language: v.language,
      sample: v.sample,
      ...(v.audioUrl ? { audioUrl: v.audioUrl } : {}),
      ...(v.photoUrl ? { photoUrl: v.photoUrl } : {}),
    })),
    doses,
  };
}

/** Reads the records copy out of a file made by `buildRecordsPdf`. Null if it is not one, or fails any check. */
export function readRecords(fileText: string): Records | null {
  const start = fileText.indexOf(BEGIN);
  const end = fileText.indexOf(END, start + BEGIN.length);
  if (start < 0 || end < 0) return null;
  const encoded = fileText.slice(start + BEGIN.length, end).replace(/\s+/g, "");
  try {
    const parsed = RecordsSchema.safeParse(JSON.parse(fromBase64(encoded)));
    if (!parsed.success) return null;
    // Every visit must belong to someone in the file.
    const ids = new Set(parsed.data.people.map((p) => p.id));
    const visits = parsed.data.visits.filter((v) => ids.has(v.personId));
    // A dose key starts with its visit id; doses for missing visits are dropped.
    const visitIds = new Set(visits.map((v) => v.id));
    const doses = parsed.data.doses.filter((d) => visitIds.has(d.key.split(":")[0]));
    return { ...parsed.data, visits, doses };
  } catch {
    return null;
  }
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(encoded: string): string {
  const bin = atob(encoded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// ---------- The readable summary ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dateOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

/** The built-in PDF font only has Latin letters; anything else becomes "?". */
const ascii = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7e]/g, "?");

function medicineLine(m: Medicine): string {
  const parts = [m.strength ? `${m.name} ${m.strength}` : m.name];
  const when = sortTimings(m.timing).join(", ");
  if (m.dose) parts.push(m.dose);
  if (when) parts.push(when);
  if (m.food) parts.push(m.food.replace(/_/g, " "));
  parts.push(m.days ? `${m.days} days` : "duration not said");
  const flag =
    m.nameStatus !== "unclear" ? "" : m.checkedAt ? "  [name unclear; family checked the paper]" : "  [please check the name]";
  return `- ${parts.join(", ")}${flag}`;
}

type Line = { text: string; size: number; bold?: boolean; gap?: number };

function summaryLines(r: Records): Line[] {
  const lines: Line[] = [
    { text: "Parchi - family health record", size: 18, bold: true },
    { text: `Exported ${dateOf(r.exportedAt)}. Medicines and doses exactly as the doctor said them.`, size: 10, gap: 4 },
    { text: "To move these records to another phone, open Parchi there and choose Import records.", size: 10, gap: 14 },
  ];
  // The phone holder first, then everyone else in the order they were added.
  const people = [...r.people].sort((a, b) => Number(b.id === r.ownerId) - Number(a.id === r.ownerId) || a.createdAt - b.createdAt);
  for (const p of people) {
    const age = p.birthYear ? `, ${new Date(r.exportedAt).getFullYear() - p.birthYear} years` : "";
    lines.push({ text: `${p.name}${age}`, size: 14, bold: true, gap: 12 });
    const visits = r.visits.filter((v) => v.personId === p.id).sort((a, b) => b.createdAt - a.createdAt);
    if (visits.length === 0) lines.push({ text: "No visits saved yet.", size: 10, gap: 4 });
    for (const v of visits) {
      lines.push({ text: `${dateOf(v.createdAt)}${v.plan.problem ? ` - ${v.plan.problem}` : ""}${v.sample ? " (sample)" : ""}`, size: 11, bold: true, gap: 8 });
      for (const m of v.plan.medicines) lines.push({ text: medicineLine(m), size: 10, gap: 2 });
      if (v.plan.nextStep) lines.push({ text: `Next: ${v.plan.nextStep}`, size: 10, gap: 2 });
    }
  }
  lines.push({ text: "Parchi repeats what the doctor said. It is not medical advice.", size: 9, gap: 18 });
  return lines;
}

/** Splits long lines to fit the page (Helvetica is about half an em wide per letter). */
function wrap(line: Line, width: number): Line[] {
  const max = Math.floor(width / (line.size * 0.5));
  const words = ascii(line.text).split(" ");
  const out: Line[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max && cur) {
      out.push({ ...line, text: cur, gap: out.length ? 1 : line.gap });
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  out.push({ ...line, text: cur, gap: out.length ? 1 : line.gap });
  return out;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

/** A small, valid PDF: A4 pages of plain text, plus the records copy in an extra object. */
export function buildRecordsPdf(r: Records): Uint8Array {
  const W = 595, H = 842, M = 50;
  const pages: string[] = [];
  let ops = "";
  let y = H - M;
  for (const line of summaryLines(r).flatMap((l) => wrap(l, W - 2 * M))) {
    const step = line.size * 1.3 + (line.gap ?? 0);
    if (y - step < M) {
      pages.push(ops);
      ops = "";
      y = H - M;
    }
    y -= step;
    ops += `BT /${line.bold ? "F2" : "F1"} ${line.size} Tf ${M} ${y.toFixed(1)} Td (${esc(line.text)}) Tj ET\n`;
  }
  pages.push(ops);

  // Objects: 1 catalog, 2 pages, 3 regular font, 4 bold font, then a page and its content per page, then the data.
  const objs: string[] = [];
  const pageIds = pages.map((_, i) => 5 + i * 2);
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  pages.forEach((content, i) => {
    const id = pageIds[i];
    objs[id] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${id + 1} 0 R >>`;
    objs[id + 1] = `<< /Length ${content.length} >>\nstream\n${content}endstream`;
  });
  const data = `${BEGIN}\n${toBase64(JSON.stringify(r)).replace(/.{1,76}/g, "$&\n")}${END}\n`;
  objs.push(`<< /Length ${data.length} >>\nstream\n${data}endstream`);

  // Everything above is ASCII, so string length equals byte length for the offsets.
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objs.length; id++) out += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
