// Sends entries that were confirmed while offline. Every step of syncEntry is
// idempotent, so a flush can be repeated or interrupted at any point. The
// server re-checks access on every request: if someone lost access while
// offline, the entry stays on the device with the error shown.
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteDraft, listDrafts, saveDraft } from "./draft-store";
import { isConflict, syncEntry } from "./entry-sync";

export const isNetworkError = (e: unknown) =>
  (typeof navigator !== "undefined" && !navigator.onLine) || e instanceof TypeError || /fetch|network|Failed to/i.test(String((e as Error)?.message));

let running: Promise<number> | null = null;

export function flushOutbox(db: SupabaseClient, userId: string): Promise<number> {
  running ??= (async () => {
    let sent = 0;
    try {
      for (const d of await listDrafts(userId)) {
        if (d.stage !== "queued" || !d.siteId || !d.date) continue;
        try {
          await syncEntry(db, d, { siteId: d.siteId, date: d.date }, { submit: true, translation: d.translation });
          if (d.help) {
            await db.from("followups").upsert(
              { id: d.help.id, site_id: d.siteId, entry_id: d.entryId, title: d.help.title },
              { onConflict: "id", ignoreDuplicates: true });
          }
          await deleteDraft(d.key);
          sent++;
        } catch (error) {
          if (isNetworkError(error)) break;
          // Changed on another device: stop retrying; the author opens it and chooses.
          await saveDraft({ ...d, ...(isConflict(error) ? { stage: "editing" as const } : {}),
            lastError: String((error as { message?: string })?.message ?? "failed") });
        }
      }
    } finally {
      running = null;
    }
    return sent;
  })();
  return running;
}
