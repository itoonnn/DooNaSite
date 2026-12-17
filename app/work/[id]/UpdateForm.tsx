"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { compress, isUploadable } from "@/lib/draft-store";
import { Icon } from "@/lib/icons";
import { translator, type Lang } from "@/lib/i18n";

type Props = { taskId: string; lang: Lang; returned?: { id: string; body: string } };

// A contractor sends photos and a short description for the site team to check.
// Ids come from the client so a retry after a dropped connection repeats safely.
export default function UpdateForm({ taskId, lang, returned }: Props) {
  const t = translator(lang);
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [body, setBody] = useState(returned?.body ?? "");
  const [updateId] = useState(() => returned?.id ?? crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!returned && files.length === 0) return setError(t("work.photoRequired"));
    setBusy(true);
    setError(null);
    try {
      // Prepare everything before writing, one photo at a time (memory), so a
      // file the server would refuse stops the send with the reason.
      const photos: { id: string; blob: Blob; type: string }[] = [];
      let unusable = 0;
      for (const [i, file] of files.entries()) {
        const photo = await compress(file);
        if (isUploadable(photo)) photos.push({ id: await stableId(updateId, i, file), ...photo });
        else unusable++;
      }
      if (unusable) return setError(t("entry.error.photo_unusable", { n: unusable }));

      const db = createClient();
      if (!returned) {
        const saved = await db.from("task_updates").upsert({ id: updateId, assignment_id: taskId, body: body.trim() },
          { onConflict: "id", ignoreDuplicates: true });
        if (saved.error) throw saved.error;
      }
      // The row may be from a failed attempt: send what the box says now.
      const text = await db.from("task_updates").update({ body: body.trim() }).eq("id", updateId);
      if (text.error) throw text.error;
      // Files already on the server are not sent again.
      const folder = `${taskId}/${updateId}`;
      const bucket = db.storage.from("task-files");
      const stored = await bucket.list(folder, { limit: 1000 });
      const have = new Set(stored.data?.map((f) => f.name));
      for (const photo of photos) {
        const { id } = photo;
        if (have.has(id)) continue;
        const row = await db.from("task_files").upsert(
          { id, update_id: updateId, assignment_id: taskId, mime_type: photo.type, byte_size: photo.blob.size },
          { onConflict: "id", ignoreDuplicates: true });
        if (row.error) throw row.error;
        const up = await bucket.upload(`${folder}/${id}`, photo.blob, { contentType: photo.type });
        if (up.error && !/exist|duplicate/i.test(up.error.message)) throw up.error;
      }
      // A failed send may have left photos the author has since swapped out. A
      // returned update keeps its earlier files; only empty rows go there.
      if (!stored.error) {
        const wanted = new Set(photos.map((p) => p.id));
        const rows = await db.from("task_files").select("id").eq("update_id", updateId);
        if (rows.error) throw rows.error;
        const stale = rows.data.map((r) => r.id as string).filter((id) => !wanted.has(id) && (!returned || !have.has(id)));
        if (stale.length) {
          const gone = await bucket.remove(stale.map((id) => `${folder}/${id}`));
          if (gone.error) throw gone.error;
          const dropped = await db.from("task_files").delete().in("id", stale);
          if (dropped.error) throw dropped.error;
        }
      }
      const sent = await db.rpc("send_task_update", { p_update: updateId });
      if (sent.error) throw sent.error;
      router.refresh();
      if (!returned) { setFiles([]); setBody(""); location.reload(); }
    } catch (err) {
      setError(/photo_required/.test(String((err as Error)?.message)) ? t("work.photoRequired") : t("work.sendFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="card section">
      <label className="field">
        <span className="label">{t("entry.photos")}</span>
        <input className="input" type="file" accept="image/*" capture="environment" multiple
          onChange={(e) => setFiles([...(e.currentTarget.files ?? [])])} />
        {files.length > 0 && <span className="hint">{t("work.photoCount", { count: String(files.length) })}</span>}
      </label>
      <label className="field">
        <span className="label">{t("work.whatDone")}</span>
        <textarea className="textarea" required maxLength={2000} rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      {error && <p className="notice error" role="alert"><Icon name="alert" />{error}</p>}
      <button className="btn btn-lg btn-block" disabled={busy}><Icon name="send" />{busy ? t("work.sending") : t("work.send")}</button>
    </form>
  );
}

// Same file in the same update → same id, so a retry does not duplicate it.
async function stableId(updateId: string, index: number, file: File) {
  const data = new TextEncoder().encode(`${updateId}|${index}|${file.name}|${file.size}|${file.lastModified}`);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data)).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x40;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
