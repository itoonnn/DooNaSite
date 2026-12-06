import type { ReactNode } from "react";
import { LANG_NAMES, type Lang, type MessageKey } from "@/lib/i18n";
import { getFmt, getLang, getT } from "@/lib/lang";
import { Icon, phaseIcon, type IconName } from "@/lib/icons";

export type CardEntry = {
  id: string; phase_name: string | null; description: string; location: string | null; workers: number | null;
  materials: string | null; next_plan: string | null; submitted_at: string | null; attachments: { id: string }[];
  source_lang?: string; source_text?: string | null; translation_status?: string;
};

const review: Record<string, [IconName, string]> = {
  pending: ["clock", "neutral"],
  approved: ["check", "success"],
  needs_info: ["chat", "attention"],
  returned: ["back", "error"],
};

export async function ReviewBadge({ state }: { state: string }) {
  const t = await getT();
  const [icon, tone] = review[state] ?? review.pending;
  return (
    <span className={"status " + tone}>
      <Icon name={icon} size={16} />
      {t(("review." + state) as MessageKey)}
    </span>
  );
}

// One entry: phase, photos first, then text and facts. `badge` and `children`
// let callers add review state, the thread and actions.
export async function EntryCard({ entry, phaseName, icon, author, badge, children, photoMissing }: {
  entry: CardEntry;
  phaseName: string;
  icon?: string | null;
  author?: string;
  badge?: ReactNode;
  children?: ReactNode;
  photoMissing?: (id: string) => boolean;
}) {
  const t = await getT();
  const fmt = await getFmt();
  const viewer = await getLang();
  const src = (entry.source_lang ?? "th") as Lang;
  const translated = entry.translation_status === "translated" && entry.source_text;
  const pending = entry.translation_status === "failed";
  // The author reads their own words; everyone else reads the Thai report.
  const mainText = translated && viewer === src ? entry.source_text! : entry.description;
  const otherText = translated ? (viewer === src ? entry.description : entry.source_text) : null;
  const otherLabel = viewer === src ? t("tr.thai") : t("tr.from", { lang: LANG_NAMES[src] });
  return (
    <article className="entry" id={"entry-" + entry.id}>
      <div className="row spread">
        <span className="row">
          <span className="phase-badge sm"><Icon name={phaseIcon(icon)} size={20} /></span>
          <strong>{phaseName}</strong>
        </span>
        {badge}
      </div>
      {entry.attachments.length > 0 && (
        <div className="entry-photos">
          {entry.attachments.map((a, i) => photoMissing?.(a.id) ? (
            <span key={a.id} className="thumb gone" role="img" aria-label={t("revision.photoGone")}>
              <Icon name="x" size={24} />
            </span>
          ) : (
            <a key={a.id} href={"/api/media/" + a.id} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element -- private, per-request media */}
              <img src={"/api/media/" + a.id} alt={`รูปที่ ${i + 1} ${phaseName}`} loading="lazy" />
            </a>
          ))}
        </div>
      )}
      {pending && (
        <p className="notice attention"><Icon name="alert" />{t("tr.pendingHead")} · {LANG_NAMES[src]} — {t("tr.pendingHeadHint")}</p>
      )}
      <p className="entry-body" lang={pending ? src : translated && viewer === src ? src : "th"}>{mainText}</p>
      {otherText && (
        <details className="orig">
          <summary>{otherLabel}</summary>
          <p className="entry-body" lang={viewer === src ? "th" : src}>{otherText}</p>
        </details>
      )}
      {(entry.location || entry.workers != null || entry.materials || entry.next_plan) && (
        <p className="facts">
          {entry.location && <span><Icon name="pin" size={16} />{entry.location}</span>}
          {entry.workers != null && <span><Icon name="people" size={16} />{t("report.workers", { n: entry.workers })}</span>}
          {entry.materials && <span>{t("entry.materials")}: {entry.materials}</span>}
          {entry.next_plan && <span>{t("entry.nextPlan")}: {entry.next_plan}</span>}
        </p>
      )}
      <p className="facts">
        {author && <span><Icon name="user" size={16} />{author}</span>}
        {entry.submitted_at && <span><Icon name="clock" size={16} />{fmt.time(entry.submitted_at)}</span>}
      </p>
      {children}
    </article>
  );
}
