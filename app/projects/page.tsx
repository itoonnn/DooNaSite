import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { session } from "@/lib/data";
import { getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { Shell } from "../_components/Shell";

// Chiefs group sites into projects: create and rename them here; a site's
// project is chosen when the site is created.
export default async function Projects() {
  const t = await getT();
  const { db, user } = await session();
  const { data: heads } = await db.from("org_heads").select("org_id").eq("user_id", user.id);
  const orgs = (heads ?? []).map((h) => h.org_id as string);
  if (!orgs.length) notFound();
  const [projects, sites, orgNames] = await Promise.all([
    db.from("projects").select("id,name,org_id").in("org_id", orgs).order("name"),
    db.from("sites").select("id,name,project_id").in("org_id", orgs).order("name"),
    db.from("organizations").select("id,name").in("id", orgs),
  ]);
  const orgName = new Map((orgNames.data ?? []).map((o) => [o.id, o.name]));

  async function create(form: FormData) {
    "use server";
    const { db } = await session();
    const name = String(form.get("name") ?? "").trim().slice(0, 120);
    const org = String(form.get("org") ?? "");
    if (name && orgs.includes(org)) await db.from("projects").insert({ id: randomUUID(), org_id: org, name });
    revalidatePath("/projects");
    redirect("/projects");
  }
  async function rename(form: FormData) {
    "use server";
    const { db } = await session();
    const name = String(form.get("name") ?? "").trim().slice(0, 120);
    if (name) await db.from("projects").update({ name }).eq("id", String(form.get("id")));
    revalidatePath("/projects");
    redirect("/projects");
  }

  return (
    <Shell back={{ href: "/account", label: t("account.title") }} title={t("projects.title")}>
      {(projects.data ?? []).map((p) => (
        <article key={p.id} className="entry section">
          <form action={rename} className="comment-form">
            <input type="hidden" name="id" value={p.id} />
            <label className="field">
              <span className="label">{t("projects.name")}{orgs.length > 1 ? ` · ${orgName.get(p.org_id)}` : ""}</span>
              <input className="input" name="name" defaultValue={p.name} maxLength={120} required />
            </label>
            <button className="btn btn-secondary">{t("manage.rename")}</button>
          </form>
          <div className="chips">
            {(sites.data ?? []).filter((s) => s.project_id === p.id).map((s) => (
              <Link key={s.id} className="btn btn-ghost" href={`/sites/${s.id}/settings`}>{s.name}</Link>
            ))}
          </div>
        </article>
      ))}
      {(projects.data ?? []).length === 0 && <p className="hint">{t("projects.none")}</p>}
      <form action={create} className="card">
        <label className="field">
          <span className="label">{t("projects.new")}</span>
          <input className="input" name="name" maxLength={120} required placeholder={t("projects.placeholder")} />
        </label>
        {orgs.length > 1 ? (
          <label className="field">
            <span className="label">{t("projects.org")}</span>
            <select className="select" name="org">{orgs.map((o) => <option key={o} value={o}>{orgName.get(o)}</option>)}</select>
          </label>
        ) : <input type="hidden" name="org" value={orgs[0]} />}
        <button className="btn"><Icon name="plus" />{t("projects.new")}</button>
      </form>
    </Shell>
  );
}
