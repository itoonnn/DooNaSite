import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { isManager, session, staffSite } from "@/lib/data";
import { getLang, getT } from "@/lib/lang";
import { Icon, phaseIcon } from "@/lib/icons";
import { PHASE_ICONS, STANDARD_NAMES, STANDARD_PHASES } from "@/lib/phases";
import { LANG_NAMES } from "@/lib/i18n";

const OTHER = ["en", "km", "my", "lo"] as const;
import { Shell } from "../../../_components/Shell";
import { SiteCover } from "../../../_components/SiteCover";
import CoverUpload from "./CoverUpload";

// Owner-only setup for one site: picture, name and site phases (with icons).
export default async function SiteSettings({ params }: { params: Promise<{ siteId: string }> }) {
  const t = await getT();
  const { siteId } = await params;
  const site = await staffSite(siteId);
  if (!site || !isManager(site.role)) notFound();
  const { db } = await session();
  const { data: phases } = await db.from("phases").select("id,name,icon,position,closed_at,name_i18n")
    .eq("site_id", siteId).order("position").order("name");
  const list = phases ?? [];
  const path = `/sites/${siteId}/settings`;
  const names = new Set(list.map((p) => p.name));

  async function rename(form: FormData) {
    "use server";
    const { db } = await session();
    const name = String(form.get("name") ?? "").trim();
    if (name) await db.from("sites").update({ name }).eq("id", siteId);
    revalidatePath(path);
    redirect(path);
  }
  async function addPhase(form: FormData) {
    "use server";
    const { db } = await session();
    const name = String(form.get("name") ?? "").trim();
    const icon = String(form.get("icon") ?? "build");
    const { data } = await db.from("phases").select("position").eq("site_id", siteId).order("position", { ascending: false }).limit(1);
    if (name) await db.from("phases").insert({
      site_id: siteId, name, icon, position: (data?.[0]?.position ?? 0) + 1, name_i18n: STANDARD_NAMES[name] ?? {},
    });
    revalidatePath(path);
    redirect(path);
  }
  async function savePhase(form: FormData) {
    "use server";
    const { db } = await session();
    const name = String(form.get("name") ?? "").trim();
    const names: Record<string, string> = {};
    for (const l of OTHER) {
      const v = String(form.get("name_" + l) ?? "").trim();
      if (v) names[l] = v.slice(0, 80);
    }
    if (name) await db.from("phases").update({ name, icon: String(form.get("icon")), name_i18n: names }).eq("id", String(form.get("id")));
    revalidatePath(path);
    redirect(path);
  }
  async function toggle(form: FormData) {
    "use server";
    const { db } = await session();
    await db.from("phases").update({ closed_at: form.get("closed") === "1" ? null : new Date().toISOString() })
      .eq("id", String(form.get("id")));
    revalidatePath(path);
    redirect(path);
  }
  async function move(form: FormData) {
    "use server";
    const { db } = await session();
    const { data } = await db.from("phases").select("id,position").eq("site_id", siteId).order("position").order("name");
    const rows = data ?? [];
    const i = rows.findIndex((r) => r.id === form.get("id"));
    const j = i + (form.get("dir") === "up" ? -1 : 1);
    if (i >= 0 && j >= 0 && j < rows.length) {
      // Renumber so positions stay unique, then swap the two neighbours.
      const order = rows.map((r) => r.id);
      [order[i], order[j]] = [order[j], order[i]];
      await Promise.all(order.map((id, k) => db.from("phases").update({ position: k + 1 }).eq("id", id)));
    }
    revalidatePath(path);
    redirect(path);
  }

  return (
    <Shell back={{ href: "/workspace", label: t("nav.today") }} title={t("manage.title")}>
      <Link className="btn btn-secondary btn-block" href={`/sites/${siteId}/team`}><Icon name="people" />{t("team.open")}</Link>

      <section className="card">
        <span className="label">{t("manage.cover")}</span>
        <SiteCover name={site.name} seed={siteId} coverUrl={site.cover} />
        <p className="hint">{t("manage.coverHint")}</p>
        <CoverUpload siteId={siteId} lang={await getLang()} />
      </section>

      <section className="card">
        <form action={rename} className="comment-form">
          <label className="field">
            <span className="label">{t("manage.siteName")}</span>
            <input className="input" name="name" defaultValue={site.name} maxLength={120} required />
          </label>
          <button className="btn btn-secondary">{t("manage.rename")}</button>
        </form>
      </section>

      <section className="section">
        <h2 className="section-title">{t("manage.phases")}</h2>
        {list.map((p, i) => (
          <article key={p.id} className={"entry phase-row" + (p.closed_at ? " closed" : "")}>
            <form action={savePhase} className="phase-edit">
              <input type="hidden" name="id" value={p.id} />
              <span className="phase-badge"><Icon name={phaseIcon(p.icon)} size={26} /></span>
              <label className="field">
                <span className="visually-hidden">{t("manage.phaseName")}</span>
                <input className="input" name="name" defaultValue={p.name} maxLength={80} required />
              </label>
              <label className="field">
                <span className="visually-hidden">{t("manage.icon")}</span>
                <select className="select" name="icon" defaultValue={p.icon}>
                  {PHASE_ICONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </select>
              </label>
              <details className="orig phase-langs">
                <summary>{t("manage.phaseNames")}</summary>
                {OTHER.map((l) => (
                  <label key={l} className="field">
                    <span className="hint">{LANG_NAMES[l]}</span>
                    <input className="input" name={"name_" + l} lang={l} maxLength={80}
                      defaultValue={(p.name_i18n as Record<string, string> | null)?.[l] ?? STANDARD_NAMES[p.name]?.[l] ?? ""} />
                  </label>
                ))}
              </details>
              <button className="btn btn-secondary">{t("manage.save")}</button>
            </form>
            <div className="row">
              <form action={move}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="dir" value="up" />
                <button className="icon-btn" aria-label={t("manage.up") + " " + p.name} disabled={i === 0}><Icon name="up" /></button></form>
              <form action={move}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="dir" value="down" />
                <button className="icon-btn" aria-label={t("manage.down") + " " + p.name} disabled={i === list.length - 1}><Icon name="down" /></button></form>
              <form action={toggle} style={{ marginLeft: "auto" }}>
                <input type="hidden" name="id" value={p.id} /><input type="hidden" name="closed" value={p.closed_at ? "1" : "0"} />
                {p.closed_at && <span className="status neutral" style={{ marginRight: 8 }}>{t("manage.closed")}</span>}
                <button className="btn btn-ghost">{p.closed_at ? t("manage.reopen") : t("manage.close")}</button>
              </form>
            </div>
          </article>
        ))}

        <form action={addPhase} className="card">
          <span className="label">{t("manage.addPhase")}</span>
          <input className="input" name="name" maxLength={80} required placeholder={t("manage.phaseName")} aria-label={t("manage.phaseName")} />
          <div className="phase-tiles">
            {PHASE_ICONS.map(([v, label], i) => (
              <label key={v} className="tile">
                <input type="radio" name="icon" value={v} defaultChecked={i === 0} />
                <span><Icon name={phaseIcon(v)} size={28} />{label}</span>
              </label>
            ))}
          </div>
          <button className="btn"><Icon name="plus" />{t("manage.addPhase")}</button>
        </form>

        {STANDARD_PHASES.some(([n]) => !names.has(n)) && (
          <div className="card">
            <span className="label">{t("manage.quickAdd")}</span>
            <div className="chips">
              {STANDARD_PHASES.filter(([n]) => !names.has(n)).map(([n, icon]) => (
                <form key={n} action={addPhase}>
                  <input type="hidden" name="name" value={n} /><input type="hidden" name="icon" value={icon} />
                  <button className="btn btn-secondary"><Icon name={phaseIcon(icon)} />{n}</button>
                </form>
              ))}
            </div>
          </div>
        )}
      </section>
    </Shell>
  );
}
