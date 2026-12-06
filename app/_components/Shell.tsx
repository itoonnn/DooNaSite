import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, Mark, type IconName } from "@/lib/icons";
import { type MessageKey } from "@/lib/i18n";
import { getLang, getT } from "@/lib/lang";
import { OfflineSync } from "./OfflineSync";

const tabs: [string, MessageKey, IconName][] = [
  ["/workspace", "nav.today", "home"],
  ["/inbox", "nav.inbox", "inbox"],
  ["/history", "nav.history", "history"],
  ["/account", "nav.account", "user"],
];

// App frame: brand bar on top, primary tabs at the bottom on phones and in the
// bar on wide screens. `back` replaces the brand with a back link on sub-pages.
export async function Shell({ active, back, title, children, action }: {
  active?: string;
  back?: { href: string; label?: string };
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  const t = await getT();
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          {back ? (
            <Link className="back" href={back.href}>
              <Icon name="back" />
              <span>{back.label ?? t("nav.back")}</span>
            </Link>
          ) : (
            <Link className="brand" href="/workspace" aria-label={t("app.name") + " " + t("app.thai")}>
              <Mark size={32} />
              <span className="brand-name">{t("app.name")}</span>
              <span className="brand-thai">{t("app.thai")}</span>
            </Link>
          )}
          <nav className="tabs" aria-label="เมนูหลัก">
            {tabs.map(([href, key, icon]) => (
              <Link key={href} href={href} className="tab" aria-current={active === href ? "page" : undefined}>
                <Icon name={icon} size={22} />
                <span>{t(key)}</span>
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="page">
        <OfflineSync lang={await getLang()} />
        {title && <h1 className="page-title">{title}</h1>}
        {children}
      </main>
      {action && <div className="dock">{action}</div>}
    </div>
  );
}

export type ReportState = "none" | "draft" | "open" | "submitted" | "no_work" | "entryDraft" | "entrySubmitted";

const badge: Record<ReportState, [IconName, string]> = {
  none: ["circle", "neutral"],
  open: ["circle", "neutral"],
  draft: ["pencil", "attention"],
  submitted: ["check", "success"],
  no_work: ["pause", "info"],
  entryDraft: ["pencil", "attention"],
  entrySubmitted: ["check", "success"],
};

export async function Status({ state }: { state: ReportState }) {
  const t = await getT();
  const [icon, tone] = badge[state];
  return (
    <span className={"status " + tone}>
      <Icon name={icon} size={16} />
      {t(("status." + state) as MessageKey)}
    </span>
  );
}

export function Empty({ title, hint, icon = "camera" }: { title: string; hint?: string; icon?: IconName }) {
  return (
    <div className="empty">
      <span className="empty-icon"><Icon name={icon} size={28} /></span>
      <p className="empty-title">{title}</p>
      {hint && <p className="muted">{hint}</p>}
    </div>
  );
}
