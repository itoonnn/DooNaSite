"use client";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { deleteDraft, listDrafts, type LocalDraft } from "@/lib/draft-store";
import { flushOutbox } from "@/lib/outbox";
import { Icon } from "@/lib/icons";
import { translator, type Lang, type MessageKey } from "@/lib/i18n";

// Everything this account keeps on the device, with its honest state.
export default function OutboxList({ lang }: { lang: Lang }) {
  const t = translator(lang);
  const [items, setItems] = useState<LocalDraft[] | null>(null);
  const [online, setOnline] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const db = createClient();
    const { data } = await db.auth.getSession();
    const id = data.session?.user.id;
    setItems(id ? (await listDrafts(id)).sort((a, b) => b.updatedAt - a.updatedAt) : []);
    setOnline(navigator.onLine);
  }, []);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener("online", again);
    window.addEventListener("offline", again);
    return () => { window.removeEventListener("online", again); window.removeEventListener("offline", again); };
  }, [load]);

  async function retry() {
    setBusy(true);
    const db = createClient();
    const { data } = await db.auth.getSession();
    if (data.session) await flushOutbox(db, data.session.user.id).catch(() => undefined);
    await load();
    setBusy(false);
  }

  function state(d: LocalDraft): [MessageKey, string] {
    if (d.lastError) return ["outbox.state.error", "error"];
    if (d.stage === "queued") return [online ? "outbox.state.uploading" : "outbox.state.waitingNet", "attention"];
    if (d.stage === "translate") return [online ? "outbox.state.ready" : "outbox.state.waitTranslate", online ? "info" : "attention"];
    return ["outbox.state.local", "neutral"];
  }

  if (!items) return null;
  if (!items.length) return <p className="hint">{t("outbox.empty")}</p>;
  return (
    <div className="section">
      <p className="hint">{t("outbox.hint")}</p>
      {items.some((d) => d.stage === "queued") && (
        <button className="btn btn-secondary" onClick={retry} disabled={busy || !online}><Icon name="upload" />{t("outbox.retry")}</button>
      )}
      {items.map((d) => {
        const [key, tone] = state(d);
        const href = d.siteId && d.date ? `/sites/${d.siteId}/${d.date}/new?entry=${d.entryId}` : null;
        return (
          <article key={d.key} className="entry">
            <div className="row spread">
              <span className={"status " + tone}>{t(key)}</span>
              <span className="muted">{[d.siteName, d.date].filter(Boolean).join(" · ")}</span>
            </div>
            <p className="entry-body">{d.description || "—"}</p>
            <p className="hint">{t("outbox.photos", { count: String(d.photos.length) })}</p>
            {d.lastError && <p className="notice error"><Icon name="alert" />
              {t(d.lastError === "entry_conflict" ? "outbox.conflictHint" : "outbox.errorHint")}</p>}
            <div className="row">
              {href && <a className="btn btn-secondary" href={href}>{t(d.stage === "translate" ? "outbox.review" : "outbox.open")}</a>}
              <details className="confirm">
                <summary className="btn btn-ghost">{t("outbox.discard")}</summary>
                <div className="confirm-body">
                  <p className="hint">{t("outbox.discardHint")}</p>
                  <button className="btn btn-danger" onClick={async () => { await deleteDraft(d.key); await load(); }}>{t("outbox.discardConfirm")}</button>
                </div>
              </details>
            </div>
          </article>
        );
      })}
    </div>
  );
}
