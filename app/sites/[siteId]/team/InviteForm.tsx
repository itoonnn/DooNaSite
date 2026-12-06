"use client";
import { useActionState, useState } from "react";
import { Icon } from "@/lib/icons";
import { LANG_NAMES, LANGS, translator, type Lang } from "@/lib/i18n";
import { inviteAction, type InviteResult } from "./actions";

type Props = {
  site: string;
  lang: Lang;
  /** Roles to choose from; one role hides the picker. */
  roles: ("foreman" | "site_head" | "contractor" | "chief")[];
  task?: string;
  /** Organisation, for chief invitations. */
  org?: string;
  /** Re-issue a link for a known invite: fields are fixed and hidden. */
  fixed?: { email: string; lang: Lang };
  compact?: boolean;
  /** Start folded behind a button with this label. */
  toggle?: string;
};

// Invite by email, then share the link (LINE, SMS) – no email service needed.
// The page refreshes after each invite (the pending list changes), so callers
// keep this component at a stable position/key: the new link stays on screen.
export default function InviteForm({ site, lang, roles, task, org, fixed, compact, toggle }: Props) {
  const t = translator(lang);
  const [state, action, pending] = useActionState<InviteResult, FormData>(inviteAction, null);
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(!toggle);

  async function share(link: string) {
    const text = t("team.shareText");
    if (navigator.share) {
      try { await navigator.share({ title: "DooNaSite", text, url: link }); return; } catch { /* closed: fall back to copy */ }
    }
    await navigator.clipboard?.writeText(link);
    setCopied(true);
  }

  return (
    <div className={compact ? "invite compact" : "invite"}>
      {!open && !fixed && !state?.link && (
        <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}><Icon name="plus" />{toggle}</button>
      )}
      {(open || fixed) && <form action={action} className={compact ? "row" : "section"} onSubmit={() => setCopied(false)}>
        <input type="hidden" name="site" value={site} />
        {task && <input type="hidden" name="task" value={task} />}
        {org && <input type="hidden" name="org" value={org} />}
        {fixed ? (
          <>
            <input type="hidden" name="email" value={fixed.email} />
            <input type="hidden" name="lang" value={fixed.lang} />
            <input type="hidden" name="role" value={roles[0]} />
          </>
        ) : (
          <>
            {roles.length > 1 ? (
              <fieldset className="field">
                <legend className="label">{t("team.role")}</legend>
                <div className="chips">
                  {roles.map((r, i) => (
                    <label key={r} className="chip-radio">
                      <input type="radio" name="role" value={r} defaultChecked={i === 0} />
                      <span>{t(`role.${r}`)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : <input type="hidden" name="role" value={roles[0]} />}
            <label className="field">
              <span className="label">{t("team.email")}</span>
              <input className="input" name="email" type="email" required maxLength={254} autoComplete="off" inputMode="email" />
              <span className="hint">{t("team.emailHint")}</span>
            </label>
            <label className="field">
              <span className="label">{t("team.inviteLang")}</span>
              <select className="select" name="lang" defaultValue="th">
                {LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}
              </select>
            </label>
          </>
        )}
        <button className={fixed ? "btn btn-ghost" : "btn"} disabled={pending}>
          <Icon name={fixed ? "send" : "plus"} />{fixed ? t("team.newLink") : t("team.invite")}
        </button>
      </form>}
      {state?.error && <p className="notice error" role="alert"><Icon name="alert" />{t(state.error)}</p>}
      {state?.link && (
        <div className="notice success invite-link" role="status">
          <Icon name="check" />
          <div>
            <p>{t("team.linkReady")} <strong>{state.email}</strong></p>
            <input className="input" readOnly value={state.link} aria-label={t("team.link")} onFocus={(e) => e.currentTarget.select()} />
            <div className="row">
              <button type="button" className="btn" onClick={() => share(state.link!)}><Icon name="send" />{t("team.share")}</button>
              {copied && <span className="hint">{t("team.copied")}</span>}
            </div>
            <p className="hint">{t("team.linkHint")}</p>
          </div>
        </div>
      )}
    </div>
  );
}
