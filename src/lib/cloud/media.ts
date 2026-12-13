import { z } from "zod";

/**
 * Photos and recordings in the family's backup. Each file has a key inside the
 * family's own folder of the private "media" bucket:
 *
 *   visit-audio/<visitId>        the doctor's recording (WAV)
 *   visit-photo/<visitId>        the prescription photo (JPEG)
 *   page/<paperId>.<pageIndex>   one page of an old paper (JPEG)
 *
 * Files travel one per request, as raw bytes, through our own server (the
 * page may not talk to Supabase directly).
 */

export const MEDIA_FOLDERS = ["visit-audio", "visit-photo", "page"] as const;
export type MediaFolder = (typeof MEDIA_FOLDERS)[number];

export const MEDIA_TYPES = ["image/jpeg", "audio/wav"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** Larger than any photo (1600 px JPEG) or recording (30 s of 16 kHz WAV) the app makes, and under Vercel's 4.5 MB body limit. */
export const MAX_MEDIA_BYTES = 3 * 1024 * 1024;

const ID = "[A-Za-z0-9_-]{1,100}";
const KEY = new RegExp(`^(?:visit-audio/${ID}|visit-photo/${ID}|page/${ID}\\.\\d{1,2})$`);

export const MediaKeySchema = z.string().max(220).regex(KEY);

export const isMediaKey = (key: string) => KEY.test(key);

export const visitAudioKey = (visitId: string) => `visit-audio/${visitId}`;
export const visitPhotoKey = (visitId: string) => `visit-photo/${visitId}`;
export const pageKey = (paperId: string, index: number) => `page/${paperId}.${index}`;

/** What a key points at, for saving a downloaded file in the right place. */
export type MediaTarget =
  | { kind: "visit-audio"; visitId: string }
  | { kind: "visit-photo"; visitId: string }
  | { kind: "page"; paperId: string; index: number };

export function parseMediaKey(key: string): MediaTarget | null {
  if (!isMediaKey(key)) return null;
  const [folder, rest] = key.split("/") as [MediaFolder, string];
  if (folder === "page") {
    const dot = rest.lastIndexOf(".");
    return { kind: "page", paperId: rest.slice(0, dot), index: Number(rest.slice(dot + 1)) };
  }
  return { kind: folder, visitId: rest };
}

/** The type a key's file must have. */
export const mediaTypeFor = (key: string): MediaType => (key.startsWith("visit-audio/") ? "audio/wav" : "image/jpeg");

/** Checks the first bytes, so a file is what its type says. */
export function looksLike(type: MediaType, bytes: Uint8Array): boolean {
  if (type === "image/jpeg") return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return bytes.length > 12 && text(0, 4) === "RIFF" && text(8, 12) === "WAVE";
}

export const MediaListResponseSchema = z.object({
  files: z.array(z.object({ key: MediaKeySchema, size: z.number().int().nonnegative() })).max(20000),
});
export type MediaListResponse = z.infer<typeof MediaListResponseSchema>;

/** The files that go with a deleted record, as key prefixes ("page/<id>." matches every page). */
export function mediaForDeleted(kind: string, id: string): { exact: string[]; pagePrefix: string | null } {
  if (kind === "visit") return { exact: [visitAudioKey(id), visitPhotoKey(id)], pagePrefix: null };
  if (kind === "paper") return { exact: [], pagePrefix: `${id}.` };
  return { exact: [], pagePrefix: null };
}
