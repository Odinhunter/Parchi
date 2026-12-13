import type { NextRequest } from "next/server";
import { MAX_SYNC_BODY_BYTES, parseRecord, SyncRequestSchema, type Pulled } from "@/lib/cloud/protocol";
import { admitCloud, currentSession, familyFor, setSessionCookies, signedOut, userClient } from "@/lib/server/cloud";
import { apiError, apiJson, readJson, TooLargeError } from "@/lib/server/http";
import { removeMediaForDeletes } from "@/lib/server/media";

export const dynamic = "force-dynamic";

const PAGE = 200;

/**
 * One sync round trip. Body: { upserts, deletes, confirm, since, after }.
 * Saves the phone's changes in one transaction (push_changes), then returns
 * a page of what changed in the family's backup (pull_changes).
 * Returns { email, records, next }.
 */
export async function POST(request: NextRequest) {
  const admitted = admitCloud(request);
  if ("refused" in admitted) return admitted.refused;
  const { config } = admitted;
  try {
    const body = SyncRequestSchema.safeParse(await readJson(request, MAX_SYNC_BODY_BYTES));
    if (!body.success) return apiError("bad_request");

    // Every record is checked against the same schema the phone uses, and must carry its own id.
    const upserts = [];
    for (const u of body.data.upserts) {
      const record = parseRecord(u.kind, u.id, u.record);
      if (record === null) return apiError("bad_request");
      upserts.push({
        kind: u.kind,
        id: u.id,
        patient_id: u.patientId,
        occurred_at: u.occurredAt === null ? null : new Date(u.occurredAt).toISOString(),
        record,
      });
    }

    const session = await currentSession(request, config);
    if (!session) return signedOut();
    const db = userClient(config, session.accessToken);

    const family = await familyFor(db);
    if ("refused" in family) return family.refused;
    const { familyId } = family;

    if (upserts.length > 0 || body.data.deletes.length > 0) {
      const pushed = await db.rpc("push_changes", {
        p_family: familyId,
        p_upserts: upserts,
        p_deletes: body.data.deletes,
        p_confirm: body.data.confirm,
      });
      if (pushed.error) return apiError(pushed.error.hint === "too_many_deletes" ? "too_many_deletes" : "upstream_error");
      // The photos and recordings of deleted visits and papers go too. Best
      // effort: a file left behind is removed with the account.
      if (body.data.deletes.length > 0) await removeMediaForDeletes(db, familyId, body.data.deletes).catch(() => undefined);
    }

    const pulled = await db.rpc("pull_changes", {
      p_family: familyId,
      p_since: body.data.since,
      p_after_at: body.data.after?.at ?? null,
      p_after_kind: body.data.after?.kind ?? null,
      p_after_id: body.data.after?.id ?? null,
      p_limit: PAGE,
    });
    if (pulled.error) return apiError("upstream_error");
    const rows = (pulled.data ?? []) as Array<{ kind: Pulled["kind"]; id: string; record: unknown; updated_at: string; deleted: boolean }>;
    const records: Pulled[] = rows.map((r) => ({ kind: r.kind, id: r.id, record: r.record, deleted: r.deleted, updatedAt: r.updated_at }));
    const last = rows.at(-1);
    const next = rows.length === PAGE && last ? { at: last.updated_at, kind: last.kind, id: last.id } : null;

    const response = apiJson({ email: session.email, records, next });
    return session.renewed ? setSessionCookies(response, session.renewed) : response;
  } catch (err) {
    if (err instanceof TooLargeError) return apiError("too_large");
    console.error("[cloud] sync failed", err instanceof Error ? err.name : "unknown");
    return apiError("upstream_error");
  }
}
