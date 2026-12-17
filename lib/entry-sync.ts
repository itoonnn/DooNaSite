import type { SupabaseClient } from "@supabase/supabase-js";
import type { LocalDraft } from "./draft-store";

export type Progress = { done: number; total: number };

// What the office receives. For Thai input this is the text itself; otherwise
// the Thai translation plus the original and a back-translation of that Thai.
export type Translation = {
  description: string; source_lang: string; source_text: string | null;
  translation_status: "not_needed" | "translated" | "failed";
  back_lang: string | null; back_text: string | null; back_of: string | null;
};

const blank = (v: string) => (v.trim() ? v.trim() : null);

/**
 * The entry changed on the server (another device of the same author) since
 * this device opened it, and the content differs from this device's version.
 * Nothing was written. `version` is the server's current updated_at, which the
 * author can adopt to overwrite on purpose (not possible once submitted).
 */
export class EntryConflict extends Error {
  constructor(public submitted: boolean, public version: string) {
    super("entry_conflict");
    this.name = "EntryConflict";
  }
}
export const isConflict = (e: unknown): e is EntryConflict => e instanceof EntryConflict;

function rowOf(draft: LocalDraft, translation?: Translation) {
  const workers = draft.workers.trim() === "" ? null : Number(draft.workers);
  return {
    phase_id: draft.phaseId,
    ...(translation ?? {
      description: draft.description.trim(), source_lang: "th", source_text: null,
      translation_status: "not_needed" as const, back_lang: null, back_text: null, back_of: null,
    }),
    location: blank(draft.location),
    workers: Number.isFinite(workers) ? workers : null,
    materials: blank(draft.materials),
    next_plan: blank(draft.nextPlan),
  };
}

type ServerRow = ReturnType<typeof rowOf> & { status: string; updated_at: string };
const CONTENT = ["phase_id", "description", "source_text", "location", "workers", "materials", "next_plan"] as const;
const sameContent = (server: ServerRow, mine: ReturnType<typeof rowOf>) =>
  CONTENT.every((k) => (server[k] ?? null) === (mine[k] ?? null));

// Pushes a local draft to the server. Every step is idempotent (client ids,
// insert-or-ignore, "already exists" uploads), so it is safe to retry after a
// dropped connection. Submitting is a separate RPC that verifies the files.
// A version changed elsewhere since this device opened it is not overwritten
// silently: EntryConflict lets the author choose (a retry of this device's own
// write has the same content, so it is not a conflict).
export async function syncEntry(
  db: SupabaseClient,
  draft: LocalDraft,
  where: { siteId: string; date: string },
  opts: { submit: boolean; onProgress?: (p: Progress) => void; translation?: Translation },
) {
  const report = await db.rpc("ensure_report", { p_site: where.siteId, p_date: where.date });
  if (report.error) throw report.error;

  const mine = rowOf(draft, opts.translation);
  const existing = await db.from("report_entries").select("status,updated_at," + CONTENT.join(","))
    .eq("id", draft.entryId).maybeSingle<ServerRow>();
  if (existing.error) throw existing.error;
  const server = existing.data;
  if (draft.base !== undefined && (server?.updated_at ?? null) !== draft.base && server && !sameContent(server, mine)) {
    throw new EntryConflict(server.status === "submitted", server.updated_at);
  }
  if (server?.status !== "submitted") {
    const saved = await db.from("report_entries").upsert({
      id: draft.entryId,
      report_id: report.data.id,
      site_id: where.siteId,
      ...mine,
    }).select("updated_at").single();
    if (saved.error) throw saved.error;
    // This device now holds the latest version: later retries or edits from
    // here are not conflicts. (Callers persist the draft object they passed.)
    draft.base = saved.data.updated_at;

    const folder = `${where.siteId}/${draft.entryId}`;
    // A failed send leaves rows without files; submit_entry rejects the entry
    // while one remains, so drop whatever the author has removed since.
    if (draft.removed?.length) {
      const files = await db.storage.from("report-files").remove(draft.removed.map((id) => `${folder}/${id}`));
      if (files.error) throw files.error;
      const rows = await db.from("attachments").delete().in("id", draft.removed).eq("entry_id", draft.entryId);
      if (rows.error) throw rows.error;
    }

    // Files already on the server are not sent again: a retry on mobile data
    // only pays for what is missing. If the listing fails, send everything.
    const stored = draft.photos.length
      ? await db.storage.from("report-files").list(folder, { limit: 1000 })
      : null;
    const have = new Set(stored?.data?.map((f) => f.name));

    const total = draft.photos.length;
    let done = 0;
    opts.onProgress?.({ done, total });
    for (const photo of draft.photos) {
      if (have.has(photo.id)) {
        opts.onProgress?.({ done: ++done, total });
        continue;
      }
      const row = await db.from("attachments").upsert(
        { id: photo.id, entry_id: draft.entryId, site_id: where.siteId, mime_type: photo.type, byte_size: photo.blob.size,
          taken_at: photo.takenAt ?? null },
        { onConflict: "id", ignoreDuplicates: true },
      );
      if (row.error) throw row.error;
      const path = `${folder}/${photo.id}`;
      const up = await db.storage.from("report-files").upload(path, photo.blob, { contentType: photo.type, upsert: false });
      if (up.error && !/exist|duplicate/i.test(up.error.message)) throw up.error;
      opts.onProgress?.({ done: ++done, total });
    }
  }

  if (opts.submit) {
    const sent = await db.rpc("submit_entry", { p_entry: draft.entryId });
    if (sent.error) throw sent.error;
  }
}

// Removes a photo that is already on the server (file first, then its row,
// because the storage policy needs the row to authorise the delete).
export async function removeRemotePhoto(db: SupabaseClient, path: string, id: string) {
  const file = await db.storage.from("report-files").remove([path]);
  if (file.error) throw file.error;
  const row = await db.from("attachments").delete().eq("id", id);
  if (row.error) throw row.error;
}
