"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { compress, deleteDraft, draftKey, loadDraft, saveDraft, type LocalDraft, type LocalPhoto } from "@/lib/draft-store";
import { removeRemotePhoto, syncEntry, type Progress } from "@/lib/entry-sync";
import { errorKey, t, type MessageKey } from "@/lib/i18n";
import { Icon, phaseIcon } from "@/lib/icons";
import { useDictation } from "./useDictation";

export type ServerEntry = {
  id: string; phase_id: string; description: string; location: string | null; workers: number | null;
  materials: string | null; next_plan: string | null; attachments: { id: string; storage_path: string }[];
};
type Fields = Pick<LocalDraft, "phaseId" | "description" | "location" | "workers" | "materials" | "nextPlan">;
type Shown = { id: string; url: string; remote?: string };
type Notice = { tone: "info" | "success" | "error" | "attention"; key: MessageKey; vars?: Record<string, number> };
type Step = "capture" | "review" | "sent";

// Foreman flow: photos → speak → review → send. Everything is kept on the
// device until the server confirms, so a reload or lost signal loses nothing.
export default function EntryForm({ userId, siteId, siteName, date, dateLabel, phases, initial, entryId, returnNote }: {
  userId: string; siteId: string; siteName: string; date: string; dateLabel: string;
  phases: { id: string; name: string; icon: string }[]; initial: ServerEntry | null; entryId: string; returnNote?: string;
}) {
  const db = useMemo(() => createClient(), []);
  const key = draftKey(userId, entryId);
  const lastPhaseKey = "doonasite:phase:" + userId + ":" + siteId;
  const [fields, setFields] = useState<Fields>({
    phaseId: initial?.phase_id ?? (phases.length === 1 ? phases[0].id : ""),
    description: initial?.description ?? "",
    location: initial?.location ?? "",
    workers: initial?.workers?.toString() ?? "",
    materials: initial?.materials ?? "",
    nextPlan: initial?.next_plan ?? "",
  });
  const [local, setLocal] = useState<LocalPhoto[]>([]);
  const [remote, setRemote] = useState(initial?.attachments ?? []);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>("capture");
  const [pickPhase, setPickPhase] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [needHelp, setNeedHelp] = useState(false);
  const [helpText, setHelpText] = useState("");
  const [helpId] = useState(() => crypto.randomUUID());
  const [helpSent, setHelpSent] = useState(false);
  const urls = useRef(new Map<string, string>());
  const dictation = useDictation((text) =>
    setFields((f) => ({ ...f, description: (f.description.trim() ? f.description.trimEnd() + " " : "") + text })));

  useEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.get("entry") !== entryId) {
      url.searchParams.set("entry", entryId);
      history.replaceState(history.state, "", url);
    }
    // Default to the phase this person used last on this site.
    const last = localStorage.getItem(lastPhaseKey);
    if (!initial && last && phases.some((p) => p.id === last)) setFields((f) => ({ ...f, phaseId: f.phaseId || last }));
    loadDraft(key).then((saved) => {
      if (saved) {
        setFields({ phaseId: saved.phaseId, description: saved.description, location: saved.location,
          workers: saved.workers, materials: saved.materials, nextPlan: saved.nextPlan });
        setLocal(saved.photos);
      }
    }).catch(() => undefined).finally(() => setReady(true));
    const map = urls.current;
    return () => map.forEach((u) => URL.revokeObjectURL(u));
  }, [entryId, key, lastPhaseKey, initial, phases]);

  useEffect(() => {
    if (!ready || step === "sent") return;
    const timer = setTimeout(() => {
      saveDraft({ key, entryId, ...fields, photos: local, updatedAt: Date.now() }).catch(() => undefined);
    }, 400);
    return () => clearTimeout(timer);
  }, [fields, local, ready, key, entryId, step]);

  const urlOf = (p: LocalPhoto) => {
    let u = urls.current.get(p.id);
    if (!u) urls.current.set(p.id, (u = URL.createObjectURL(p.blob)));
    return u;
  };
  const shown: Shown[] = [
    ...remote.map((a) => ({ id: a.id, url: "/api/media/" + a.id, remote: a.storage_path })),
    ...local.map((p) => ({ id: p.id, url: urlOf(p) })),
  ];
  const phase = phases.find((p) => p.id === fields.phaseId);

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const added = await Promise.all([...files].map(async (f) => ({ id: crypto.randomUUID(), ...(await compress(f)) })));
    setLocal((cur) => [...cur, ...added]);
    setNotice(null);
  }

  async function removePhoto(photo: Shown) {
    if (!photo.remote) {
      setLocal((cur) => cur.filter((p) => p.id !== photo.id));
      const u = urls.current.get(photo.id);
      if (u) URL.revokeObjectURL(u);
      urls.current.delete(photo.id);
      return;
    }
    try {
      await removeRemotePhoto(db, photo.remote, photo.id);
      setRemote((cur) => cur.filter((a) => a.id !== photo.id));
    } catch {
      setNotice({ tone: "error", key: "entry.error.generic" });
    }
  }

  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [k]: e.target.value }));

  function review() {
    if (!shown.length) return setNotice({ tone: "error", key: "entry.error.photo_required" });
    if (!fields.description.trim()) return setNotice({ tone: "error", key: "entry.error.description_required" });
    if (!fields.phaseId) return setPickPhase(true);
    dictation.stop();
    setNotice(null);
    setStep("review");
    window.scrollTo({ top: 0 });
  }

  async function send() {
    setBusy(true);
    const draft: LocalDraft = { key, entryId, ...fields, photos: local, updatedAt: Date.now() };
    try {
      await saveDraft(draft);
      await syncEntry(db, draft, { siteId, date }, {
        submit: true,
        onProgress: (p: Progress) => p.total && setNotice({ tone: "attention", key: "entry.state.uploading", vars: { ...p } }),
      });
      localStorage.setItem(lastPhaseKey, fields.phaseId);
      if (needHelp && helpText.trim()) {
        const help = await db.from("followups").upsert(
          { id: helpId, site_id: siteId, entry_id: entryId, title: helpText.trim() },
          { onConflict: "id", ignoreDuplicates: true },
        );
        setHelpSent(!help.error);
      }
      await deleteDraft(key).catch(() => undefined);
      setNotice(null);
      setStep("sent");
      window.scrollTo({ top: 0 });
    } catch (error) {
      const offline = !navigator.onLine || error instanceof TypeError || /fetch/i.test(String((error as Error)?.message));
      setNotice(offline
        ? { tone: "attention", key: "entry.state.offline" }
        : { tone: "error", key: errorKey((error as { message?: string })?.message, "entry") });
    } finally {
      setBusy(false);
    }
  }

  const noticeIcon = { info: "check", success: "check", error: "alert", attention: "upload" } as const;
  const status = (
    <p className={notice ? `notice ${notice.tone}` : "visually-hidden"} role="status" aria-live="polite">
      {notice && <Icon name={noticeIcon[notice.tone]} />}
      {notice && t(notice.key, notice.vars)}
    </p>
  );
  const report = `/sites/${siteId}/${date}`;

  if (step === "sent") {
    return (
      <div className="section">
        <div className="done">
          <span className="done-icon"><Icon name="check" size={36} /></span>
          <h2 className="page-title">{t("entry.sentTitle")}</h2>
          <p className="muted">{t("entry.sentHint")}</p>
          {helpSent && <p className="status attention"><Icon name="flag" size={16} />{t("entry.sentHelp")}</p>}
        </div>
        <a className="btn btn-lg btn-block" href={`${report}/new`}>
          <Icon name="camera" size={22} />{t("entry.another")}
        </a>
        <Link className="btn btn-secondary btn-block" href="/workspace">{t("entry.backToday")}</Link>
      </div>
    );
  }

  if (step === "review") {
    return (
      <div className="section">
        <h2 className="section-title">{t("entry.reviewTitle")}</h2>
        <article className="entry">
          <div className="row spread">
            <span className="row">
              <span className="phase-badge sm"><Icon name={phaseIcon(phase?.icon)} size={20} /></span>
              <strong>{phase?.name}</strong>
            </span>
            <span className="muted">{siteName} · {dateLabel}</span>
          </div>
          <div className="entry-photos">
            {shown.map((p, i) => (
              <span key={p.id} className="thumb">
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob or private media */}
                <img src={p.url} alt={`รูปที่ ${i + 1}`} />
              </span>
            ))}
          </div>
          <p className="entry-body">{fields.description}</p>
          {(fields.location || fields.workers || fields.materials || fields.nextPlan) && (
            <p className="facts">
              {fields.location && <span><Icon name="pin" size={16} />{fields.location}</span>}
              {fields.workers && <span><Icon name="people" size={16} />{t("report.workers", { n: fields.workers })}</span>}
              {fields.materials && <span>{t("entry.materials")}: {fields.materials}</span>}
              {fields.nextPlan && <span>{t("entry.nextPlan")}: {fields.nextPlan}</span>}
            </p>
          )}
        </article>
        {needHelp && helpText.trim() && (
          <p className="notice attention"><Icon name="flag" />{t("entry.needHelp")}: {helpText}</p>
        )}
        {status}
        <div className="actions">
          <button type="button" className="btn btn-secondary" onClick={() => setStep("capture")} disabled={busy}>
            <Icon name="pencil" />{t("entry.edit")}
          </button>
          <button type="button" className="btn btn-lg" onClick={send} disabled={busy}>
            <Icon name="send" />{t("entry.send")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="section" onSubmit={(e) => { e.preventDefault(); review(); }}>
      {returnNote && (
        <p className="notice error"><Icon name="back" />{t("entry.returnedNote")}: {returnNote}</p>
      )}
      <div className="card">
        {shown.length === 0 ? (
          <label className="capture">
            <Icon name="camera" size={40} />
            <span className="capture-title">{t("entry.capture")}</span>
            <span className="hint">{t("entry.photoHint")}</span>
            <input type="file" accept="image/*" multiple onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
          </label>
        ) : (
          <div className="photos" aria-label={t("entry.photos")}>
            {shown.map((p, i) => (
              <div key={p.id} className="photo">
                {/* eslint-disable-next-line @next/next/no-img-element -- local blob or private media */}
                <img src={p.url} alt={`รูปที่ ${i + 1}`} />
                <button type="button" className="remove" onClick={() => removePhoto(p)}
                  aria-label={`${t("entry.removePhoto")} ${i + 1}`}>
                  <Icon name="x" size={18} />
                </button>
              </div>
            ))}
            <label className="photo-add">
              <Icon name="camera" size={26} />
              <span>{t("entry.captureMore")}</span>
              <input type="file" accept="image/*" multiple onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
        )}
      </div>

      <div className="card">
        <label className="field">
          <span className="label">{t("entry.description")}</span>
          <textarea className="textarea" value={fields.description} onChange={set("description")} maxLength={4000}
            placeholder={t("entry.descriptionPlaceholder")} />
        </label>
        {dictation.supported ? (
          <>
            <button type="button" className={"btn btn-block mic" + (dictation.listening ? " listening" : "")}
              onClick={dictation.listening ? dictation.stop : dictation.start} aria-pressed={dictation.listening}>
              <Icon name="mic" size={22} />
              {dictation.listening ? t("entry.listening") : t("entry.speak")}
            </button>
            <p className="hint">{t("entry.speakHint")} · {t("entry.speakPrivacy")}</p>
          </>
        ) : (
          <p className="hint">{t("entry.speakUnsupported")}</p>
        )}
      </div>

      <div className="card">
        {phase && !pickPhase ? (
          <div className="row spread">
            <span className="row">
              <span className="phase-badge"><Icon name={phaseIcon(phase.icon)} size={28} /></span>
              <span><span className="hint">{t("entry.phase")}</span><br /><strong>{phase.name}</strong></span>
            </span>
            {phases.length > 1 && (
              <button type="button" className="btn btn-ghost" onClick={() => setPickPhase(true)}>{t("entry.changePhase")}</button>
            )}
          </div>
        ) : (
          <fieldset className="plain">
            <legend className="label">{t("entry.phase")}</legend>
            <div className="phase-tiles">
              {phases.map((p) => (
                <label key={p.id} className="tile">
                  <input type="radio" name="phase" value={p.id} checked={fields.phaseId === p.id}
                    onChange={(e) => { set("phaseId")(e); setPickPhase(false); }} />
                  <span><Icon name={phaseIcon(p.icon)} size={32} />{p.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <details className="more">
          <summary><Icon name="chevron" />{t("entry.more")}</summary>
          <div>
            <div className="grid-2">
              <label className="field">
                <span className="label">{t("entry.location")}</span>
                <input className="input" value={fields.location} onChange={set("location")} maxLength={200} />
              </label>
              <label className="field">
                <span className="label">{t("entry.workers")}</span>
                <input className="input" value={fields.workers} onChange={set("workers")} inputMode="numeric" pattern="[0-9]*" maxLength={4} />
              </label>
            </div>
            <label className="field">
              <span className="label">{t("entry.materials")}</span>
              <input className="input" value={fields.materials} onChange={set("materials")} maxLength={1000} />
            </label>
            <label className="field">
              <span className="label">{t("entry.nextPlan")}</span>
              <input className="input" value={fields.nextPlan} onChange={set("nextPlan")} maxLength={1000} />
            </label>
          </div>
        </details>
      </div>

      <div className={"card help" + (needHelp ? " on" : "")}>
        <label className="switch">
          <input type="checkbox" checked={needHelp} onChange={(e) => setNeedHelp(e.target.checked)} />
          <span className="phase-badge sm flag"><Icon name="flag" size={18} /></span>
          <span className="label">{t("entry.needHelp")}</span>
        </label>
        {needHelp && (
          <label className="field">
            <span className="hint">{t("entry.needHelpHint")}</span>
            <textarea className="textarea" rows={2} maxLength={500} value={helpText} onChange={(e) => setHelpText(e.target.value)}
              placeholder={t("entry.needHelpPlaceholder")} aria-label={t("entry.needHelp")} />
          </label>
        )}
      </div>

      {status}
      <button type="submit" className="btn btn-lg btn-block" disabled={!ready}>
        <Icon name="check" />{t("entry.review")}
      </button>
    </form>
  );
}
