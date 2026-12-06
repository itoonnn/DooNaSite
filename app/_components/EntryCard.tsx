import type { ReactNode } from "react";
import { thaiTime } from "@/lib/dates";
import { t, type MessageKey } from "@/lib/i18n";
import { Icon, phaseIcon, type IconName } from "@/lib/icons";

export type CardEntry = {
  id: string; phase_name: string | null; description: string; location: string | null; workers: number | null;
  materials: string | null; next_plan: string | null; submitted_at: string | null; attachments: { id: string }[];
};

const review: Record<string, [IconName, string]> = {
  pending: ["clock", "neutral"],
  approved: ["check", "success"],
  needs_info: ["chat", "attention"],
  returned: ["back", "error"],
};

export function ReviewBadge({ state }: { state: string }) {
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
export function EntryCard({ entry, phaseName, icon, author, badge, children, photoMissing }: {
  entry: CardEntry;
  phaseName: string;
  icon?: string | null;
  author?: string;
  badge?: ReactNode;
  children?: ReactNode;
  photoMissing?: (id: string) => boolean;
}) {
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
      <p className="entry-body">{entry.description}</p>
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
        {entry.submitted_at && <span><Icon name="clock" size={16} />{thaiTime(entry.submitted_at)}</span>}
      </p>
      {children}
    </article>
  );
}
