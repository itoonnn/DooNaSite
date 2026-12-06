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

// Pushes a local draft to the server. Every step is idempotent (client ids,
// insert-or-ignore, "already exists" uploads), so it is safe to retry after a
// dropped connection. Submitting is a separate RPC that verifies the files.
export async function syncEntry(
  db: SupabaseClient,
  draft: LocalDraft,
  where: { siteId: string; date: string },
  opts: { submit: boolean; onProgress?: (p: Progress) => void; translation?: Translation },
) {
  const report = await db.rpc("ensure_report", { p_site: where.siteId, p_date: where.date });
  if (report.error) throw report.error;

  const existing = await db.from("report_entries").select("status").eq("id", draft.entryId).maybeSingle();
  if (existing.data?.status !== "submitted") {
    const workers = draft.workers.trim() === "" ? null : Number(draft.workers);
    const saved = await db.from("report_entries").upsert({
      id: draft.entryId,
      report_id: report.data.id,
      site_id: where.siteId,
      phase_id: draft.phaseId,
      ...(opts.translation ?? {
        description: draft.description.trim(), source_lang: "th", source_text: null,
        translation_status: "not_needed", back_lang: null, back_text: null, back_of: null,
      }),
      location: blank(draft.location),
      workers: Number.isFinite(workers) ? workers : null,
      materials: blank(draft.materials),
      next_plan: blank(draft.nextPlan),
    });
    if (saved.error) throw saved.error;

    const total = draft.photos.length;
    let done = 0;
    opts.onProgress?.({ done, total });
    for (const photo of draft.photos) {
      const row = await db.from("attachments").upsert(
        { id: photo.id, entry_id: draft.entryId, site_id: where.siteId, mime_type: photo.type, byte_size: photo.blob.size },
        { onConflict: "id", ignoreDuplicates: true },
      );
      if (row.error) throw row.error;
      const path = `${where.siteId}/${draft.entryId}/${photo.id}`;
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
