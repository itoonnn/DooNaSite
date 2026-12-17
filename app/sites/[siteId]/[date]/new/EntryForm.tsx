"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { compress, deleteDraft, draftKey, isQuotaError, isUploadable, loadDraft, saveDraft, type DraftStage, type LocalDraft, type LocalPhoto } from "@/lib/draft-store";
import { isNetworkError } from "@/lib/outbox";
import { isConflict, removeRemotePhoto, syncEntry, type Progress, type Translation } from "@/lib/entry-sync";
import { errorKey, isLang, LANG_NAMES, LANG_TAGS, LANGS, translator, type Lang, type MessageKey } from "@/lib/i18n";
import { takenAt } from "@/lib/exif";
import { missingNumbers, numbersIn, sameNumbers } from "@/lib/numbers";
import { Icon, phaseIcon } from "@/lib/icons";
import { useDictation } from "./useDictation";

export type ServerEntry = {
  id: string; phase_id: string; description: string; location: string | null; workers: number | null;
  materials: string | null; next_plan: string | null; attachments: { id: string; storage_path: string }[];
  source_lang?: string; source_text?: string | null; updated_at?: string;
};
type Fields = Pick<LocalDraft, "phaseId" | "description" | "location" | "workers" | "materials" | "nextPlan">;
type Shown = { id: string; url: string; remote?: string };
type Notice = { tone: "info" | "success" | "error" | "attention"; key: MessageKey; vars?: Record<string, number> };
type Step = "capture" | "review" | "sent" | "queued" | "waitTranslate";

// Foreman flow: photos → speak → review → send. Everything is kept on the
// device until the server confirms, so a reload or lost signal loses nothing.
export default function EntryForm({ userId, siteId, siteName, date, dateLabel, phases, initial, entryId: entryIdProp, returnNote, lang, reviewLang, multilingual }: {
  userId: string; siteId: string; siteName: string; date: string; dateLabel: string;
  phases: { id: string; name: string; icon: string }[]; initial: ServerEntry | null; entryId: string; returnNote?: string;
  lang: Lang; reviewLang: Lang;
  /** Off until a translation provider is enabled: entries are then always Thai. */
  multilingual: boolean;
}) {
  const db = useMemo(() => createClient(), []);
  // Offline, the service worker may serve a cached copy of this page made for
  // another entry; the entry in the address bar wins. (Not rendered: no
  // hydration difference.)
  const [entryId] = useState(() => {
    const asked = typeof window === "undefined" ? null : new URL(location.href).searchParams.get("entry");
    return asked && /^[0-9a-f-]{36}$/i.test(asked) ? asked : entryIdProp;
  });
  const t = translator(lang);
  const [sourceLang, setSourceLang] = useState<Lang>(
    !multilingual ? "th" : initial && isLang(initial.source_lang) ? initial.source_lang : lang);
  const [tr, setTr] = useState<Translation | null>(null);
  const [translating, setTranslating] = useState(false);
  const key = draftKey(userId, entryId);
  const lastPhaseKey = "doonasite:phase:" + userId + ":" + siteId;
  const [fields, setFields] = useState<Fields>({
    phaseId: initial?.phase_id ?? (phases.length === 1 ? phases[0].id : ""),
    description: (initial?.source_lang && initial.source_lang !== "th" ? initial.source_text : null) ?? initial?.description ?? "",
    location: initial?.location ?? "",
    workers: initial?.workers?.toString() ?? "",
    materials: initial?.materials ?? "",
    nextPlan: initial?.next_plan ?? "",
  });
  const [local, setLocal] = useState<LocalPhoto[]>([]);
  const [remote, setRemote] = useState(initial?.attachments ?? []);
  const [removed, setRemoved] = useState<string[]>([]);
  const [preparing, setPreparing] = useState<{ done: number; total: number } | null>(null);
  const [unusable, setUnusable] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step>("capture");
  const [pickPhase, setPickPhase] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [needHelp, setNeedHelp] = useState(false);
  const [helpText, setHelpText] = useState("");
  const [helpId] = useState(() => crypto.randomUUID());
  const [helpSent, setHelpSent] = useState(false);
  // A queued draft stays queued until its content is changed again.
  const loaded = useRef<{ stage: DraftStage; snapshot: string }>({ stage: "editing", snapshot: "" });
  // The server version this device started from (see LocalDraft.base). A
  // cached offline page may carry another entry's data, so only trust a match.
  const base = useRef<string | null | undefined>(initial?.id === entryId ? initial.updated_at ?? null : null);
  const [conflict, setConflict] = useState<{ submitted: boolean; version: string } | null>(null);
  const urls = useRef(new Map<string, string>());
  const dictation = useDictation((text) =>
    setFields((f) => ({ ...f, description: (f.description.trim() ? f.description.trimEnd() + " " : "") + text })),
    LANG_TAGS[sourceLang]);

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
        setRemoved(saved.removed ?? []);
        if (multilingual && isLang(saved.sourceLang)) setSourceLang(saved.sourceLang);
        const restored = { phaseId: saved.phaseId, description: saved.description, location: saved.location,
          workers: saved.workers, materials: saved.materials, nextPlan: saved.nextPlan };
        loaded.current = { stage: saved.stage ?? "editing", snapshot: JSON.stringify([restored, saved.photos.map((x) => x.id)]) };
        base.current = saved.base;
      }
    }).catch(() => undefined).finally(() => setReady(true));
    const map = urls.current;
    return () => map.forEach((u) => URL.revokeObjectURL(u));
  }, [entryId, key, lastPhaseKey, initial, phases]);

  useEffect(() => {
    // Only while writing: a queued entry must not be turned back into a draft.
    if (!ready || (step !== "capture" && step !== "review")) return;
    const timer = setTimeout(() => {
      const same = JSON.stringify([fields, local.map((x) => x.id)]) === loaded.current.snapshot;
      saveDraft({ key, entryId, ...fields, sourceLang, photos: local, removed, updatedAt: Date.now(),
        siteId, siteName, date, stage: same ? loaded.current.stage : "editing", base: base.current })
        .catch((e) => isQuotaError(e) && setNotice({ tone: "error", key: "entry.error.storage" }));
    }, 400);
    return () => clearTimeout(timer);
  }, [fields, local, removed, ready, key, entryId, step, sourceLang, siteId, siteName, date]);

  const urlOf = (p: LocalPhoto) => {
    let u = urls.current.get(p.id);
    if (!u) urls.current.set(p.id, (u = URL.createObjectURL(p.blob)));
    return u;
  };
  // After a failed send a photo can be both on the server and still here.
  const shown: Shown[] = [
    ...remote.filter((a) => !removed.includes(a.id) && !local.some((p) => p.id === a.id)).map((a) => ({ id: a.id, url: "/api/media/" + a.id + "?w=320", remote: a.storage_path })),
    ...local.map((p) => ({ id: p.id, url: urlOf(p) })),
  ];
  const phase = phases.find((p) => p.id === fields.phaseId);

  // One photo at a time: decoding many camera photos at once can exhaust a
  // phone's memory. Each one appears (and is saved) as soon as it is ready.
  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files]; // the input is cleared right after this call
    setNotice(null);
    setUnusable(0);
    try {
      for (const [i, file] of list.entries()) {
        setPreparing({ done: i + 1, total: list.length });
        await new Promise((r) => setTimeout(r, 30)); // let the progress paint
        const photo = await compress(file);
        if (!isUploadable(photo)) {
          setUnusable((n) => n + 1);
          continue;
        }
        const added = { id: crypto.randomUUID(), ...photo, takenAt: await takenAt(file) };
        setLocal((cur) => [...cur, added]);
      }
    } finally {
      setPreparing(null);
    }
  }

  async function removePhoto(photo: Shown) {
    if (!photo.remote) {
      setLocal((cur) => cur.filter((p) => p.id !== photo.id));
      const u = urls.current.get(photo.id);
      if (u) URL.revokeObjectURL(u);
      urls.current.delete(photo.id);
      setRemoved((cur) => [...cur, photo.id]);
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

  async function translateText(text: string, from: Lang, to: Lang): Promise<string | null> {
    if (from === to) return text;
    try {
      const res = await fetch("/api/translate", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, from, to }),
      });
      const body = await res.json();
      return body.ok ? String(body.text) : null;
    } catch {
      return null;
    }
  }

  // Thai input goes as is. Other languages: translate to Thai, then translate
  // that Thai back into the reviewer's language so they can confirm meaning.
  async function review() {
    if (preparing) return;
    if (!shown.length) return setNotice({ tone: "error", key: "entry.error.photo_required" });
    if (!fields.description.trim()) return setNotice({ tone: "error", key: "entry.error.description_required" });
    if (!fields.phaseId) return setPickPhase(true);
    dictation.stop();
    setNotice(null);
    const source = fields.description.trim();
    if (sourceLang === "th") {
      setTr({ description: source, source_lang: "th", source_text: null, translation_status: "not_needed", back_lang: null, back_text: null, back_of: null });
    } else if (!navigator.onLine) {
      await keepLocally("translate");
      return setStep("waitTranslate");
    } else {
      setTranslating(true);
      const thai = await translateText(source, sourceLang, "th");
      const back = thai ? await translateText(thai, "th", reviewLang) : null;
      setTranslating(false);
      setTr(thai && back
        ? { description: thai, source_lang: sourceLang, source_text: source, translation_status: "translated", back_lang: reviewLang, back_text: back, back_of: thai }
        : { description: source, source_lang: sourceLang, source_text: source, translation_status: "failed", back_lang: null, back_text: null, back_of: null });
    }
    setStep("review");
    window.scrollTo({ top: 0 });
  }

  // Confirmed but not sent: keep everything on the device for the outbox.
  async function keepLocally(stage: DraftStage) {
    const draft: LocalDraft = {
      key, entryId, ...fields, sourceLang, photos: local, removed, updatedAt: Date.now(), siteId, siteName, date, stage,
      base: base.current,
      translation: stage === "queued" ? tr ?? undefined : undefined,
      help: needHelp && helpText.trim() ? { id: helpId, title: helpText.trim() } : undefined,
    };
    try {
      await saveDraft(draft);
    } catch (e) {
      setNotice({ tone: "error", key: isQuotaError(e) ? "entry.error.storage" : "entry.error.generic" });
      throw e;
    }
    loaded.current = { stage, snapshot: JSON.stringify([fields, local.map((x) => x.id)]) };
    window.dispatchEvent(new Event("doonasite:outbox"));
  }

  async function send() {
    setBusy(true);
    setConflict(null);
    const draft: LocalDraft = { key, entryId, ...fields, sourceLang, photos: local, removed, updatedAt: Date.now(), siteId, siteName, date, base: base.current };
    if (!navigator.onLine) {
      try { await keepLocally("queued"); setStep("queued"); } catch { /* notice shown */ }
      return setBusy(false);
    }
    try {
      await saveDraft(draft);
      await syncEntry(db, draft, { siteId, date }, {
        submit: true,
        translation: tr ?? undefined,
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
      // The server may now hold this device's version (written before the error).
      if (draft.base !== base.current) {
        base.current = draft.base;
        await saveDraft(draft).catch(() => undefined);
      }
      if (isConflict(error)) {
        setNotice(null);
        setConflict({ submitted: error.submitted, version: error.version });
      } else if (isNetworkError(error)) {
        try { await keepLocally("queued"); setStep("queued"); window.scrollTo({ top: 0 }); } catch { /* notice shown */ }
      } else {
        setNotice({ tone: "error", key: errorKey((error as { message?: string })?.message, "entry") });
      }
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

  if (step === "queued" || step === "waitTranslate") {
    return (
      <div className="section">
        <div className="done">
          <span className="done-icon pending"><Icon name="upload" size={36} /></span>
          <h2 className="page-title">{t(step === "queued" ? "entry.queuedTitle" : "entry.waitTranslateTitle")}</h2>
          <p className="muted">{t(step === "queued" ? "entry.queuedHint" : "entry.waitTranslateHint")}</p>
        </div>
        <Link className="btn btn-secondary btn-block" href="/outbox"><Icon name="upload" />{t("outbox.title")}</Link>
        <a className="btn btn-lg btn-block" href={`${report}/new`}>
          <Icon name="camera" size={22} />{t("entry.another")}
        </a>
      </div>
    );
  }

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
          {tr?.translation_status === "translated" ? (
            <div className="section">
              <div className="tr-block" lang={sourceLang}>
                <span className="tr-label">{t("tr.original")} · {LANG_NAMES[sourceLang]}</span>
                <span className="entry-body">{tr.source_text}</span>
              </div>
              <div className="tr-block thai" lang="th">
                <span className="tr-label">{t("tr.thai")}</span>
                <span className="entry-body">{tr.description}</span>
              </div>
              <div className="tr-block back" lang={reviewLang}>
                <span className="tr-label">{t("tr.back")} · {LANG_NAMES[reviewLang]}</span>
                <span className="entry-body">{tr.back_text}</span>
                <span className="hint">{t("tr.backHint")}</span>
              </div>
              {numbersIn(tr.source_text ?? "").length > 0 && (
                <p className={"notice " + (sameNumbers(tr.source_text ?? "", tr.description) ? "success" : "attention")}>
                  <Icon name={sameNumbers(tr.source_text ?? "", tr.description) ? "check" : "alert"} />
                  {sameNumbers(tr.source_text ?? "", tr.description) ? t("tr.numbersOk") : t("tr.numbersMismatch")}
                  {" · "}{missingNumbers(tr.source_text ?? "", tr.description).length > 0
                    ? <>{t("tr.numbersMissing")}: <strong>{missingNumbers(tr.source_text ?? "", tr.description).join(", ")}</strong></>
                    : <>{t("tr.numbers")}: {numbersIn(tr.source_text ?? "").join(", ")}</>}
                </p>
              )}
              <p className="hint">{t("tr.machine")}</p>
            </div>
          ) : tr?.translation_status === "failed" ? (
            <>
              <p className="notice attention"><Icon name="alert" />{t("tr.failed")}</p>
              <p className="entry-body" lang={sourceLang}>{fields.description}</p>
            </>
          ) : (
            <p className="entry-body">{fields.description}</p>
          )}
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
        {conflict ? (
          <div className="card conflict" role="alert">
            <p className="notice attention"><Icon name="alert" />
              {t(conflict.submitted ? "entry.conflict.submitted" : "entry.conflict.edited")}</p>
            <div className="actions">
              {conflict.submitted ? (
                <>
                  <a className="btn btn-secondary" href={report}>{t("entry.conflict.viewReport")}</a>
                  <button type="button" className="btn btn-danger" disabled={busy}
                    onClick={async () => { await deleteDraft(key).catch(() => undefined); location.href = report; }}>
                    {t("entry.conflict.discardMine")}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-secondary" disabled={busy}
                    onClick={async () => { await deleteDraft(key).catch(() => undefined); location.reload(); }}>
                    {t("entry.conflict.loadLatest")}
                  </button>
                  <button type="button" className="btn btn-lg" disabled={busy}
                    onClick={() => { base.current = conflict.version; void send(); }}>
                    <Icon name="send" />{t("entry.conflict.keepMine")}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : <div className="actions">
          <button type="button" className="btn btn-secondary" onClick={() => { setTr(null); setStep("capture"); }} disabled={busy}>
            <Icon name="pencil" />{t("entry.edit")}
          </button>
          <button type="button" className="btn btn-lg" onClick={send} disabled={busy || !!preparing}>
            <Icon name="send" />{t("entry.send")}
          </button>
        </div>}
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
            <input type="file" accept="image/*" multiple disabled={!!preparing || translating} onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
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
              <input type="file" accept="image/*" multiple disabled={!!preparing || translating} onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
        )}
        <p className={preparing ? "notice attention" : "visually-hidden"} aria-live="polite">
          {preparing && <><Icon name="upload" />{t("entry.preparing", preparing)}</>}
        </p>
        {unusable > 0 && (
          <p className="notice error" role="alert"><Icon name="alert" />{t("entry.error.photo_unusable", { n: unusable })}</p>
        )}
      </div>

      <div className="card">
        {multilingual && <div className="field">
          <span className="hint">{t("lang.source")}</span>
          <div className="chips" role="radiogroup" aria-label={t("lang.source")}>
            {LANGS.map((l) => (
              <label key={l} className="chip">
                <input type="radio" name="source_lang" value={l} checked={sourceLang === l} onChange={() => setSourceLang(l)} />
                <span lang={l}>{LANG_NAMES[l]}</span>
              </label>
            ))}
          </div>
        </div>}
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
      <button type="submit" className="btn btn-lg btn-block" disabled={!ready || translating || !!preparing}>
        <Icon name="check" />{translating ? t("tr.translating") : t("entry.review")}
      </button>
    </form>
  );
}
