import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { session } from "@/lib/data";
import { getT } from "@/lib/lang";
import { Icon } from "@/lib/icons";
import { Shell } from "../../_components/Shell";

// Org heads (owners) create a site, then set its picture and phases.
export default async function NewSite() {
  const t = await getT();
  const { db, user } = await session();
  const { data: heads } = await db.from("org_heads").select("org_id").eq("user_id", user.id);
  const orgs = (heads ?? []).map((h) => h.org_id);
  if (!orgs.length) notFound();
  const { data: projects } = await db.from("projects").select("id,name,org_id").in("org_id", orgs).order("name");

  async function create(form: FormData) {
    "use server";
    const { db } = await session();
    const name = String(form.get("name") ?? "").trim();
    const project = (projects ?? []).find((p) => p.id === form.get("project"));
    const id = randomUUID();
    const { error } = await db.from("sites").insert({ id, name, org_id: project?.org_id ?? orgs[0], project_id: project?.id ?? null });
    redirect(error ? "/sites/new" : `/sites/${id}/settings`);
  }

  return (
    <Shell back={{ href: "/account", label: t("account.title") }} title={t("manage.newSite")}>
      <form action={create} className="card">
        <label className="field">
          <span className="label">{t("manage.siteName")}</span>
          <input className="input" name="name" required maxLength={120} />
        </label>
        {(projects ?? []).length > 0 && (
          <label className="field">
            <span className="label">{t("manage.project")}</span>
            <select className="select" name="project">
              {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <button className="btn btn-lg btn-block"><Icon name="plus" />{t("manage.create")}</button>
      </form>
    </Shell>
  );
}
