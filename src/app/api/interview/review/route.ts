import { z } from "zod";
import { ReviewListItem } from "@/lib/background/review";
import { LANGUAGE_CODES } from "@/lib/languages";
import { apiJson, readJson } from "@/lib/server/http";
import { readReview } from "@/lib/server/interview-review";
import { withSarvam } from "@/lib/server/route-helpers";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({
  transcript: z.string().trim().min(1).max(1500),
  language: z.enum(LANGUAGE_CODES),
  by: z.enum(["self", "family"]),
  answerer: z.string().trim().min(1).max(60).nullable(),
  items: z.array(ReviewListItem).max(60),
});

/**
 * Body: { transcript, language, by, answerer, items }. Returns
 * { intent, remove, update, add, quick }: one spoken change on the review
 * screen, each part checked against the words (see src/lib/background/review.ts).
 */
export async function POST(request: Request) {
  return withSarvam(
    request,
    1,
    async () => {
      const body = Body.safeParse(await readJson(request, 24_576));
      return body.success ? body.data : null;
    },
    async (key, body) => {
      const result = await readReview(key, {
        transcript: body.transcript,
        language: body.language,
        list: body.items,
        source: { by: body.by, answerer: body.by === "family" ? body.answerer : null, via: "voice", at: Date.now() },
      });
      // Counts only: never the words, which are health information.
      if (result.dropped > 0) console.info(`[interview] review dropped ${result.dropped} unbacked change(s)`);
      return apiJson({ intent: result.intent, remove: result.remove, update: result.update, add: result.add, quick: result.quick });
    },
  );
}
