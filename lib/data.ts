// Server-only module: imports next/headers through the Supabase server client.
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "chief" | "site_head" | "foreman";
export type StaffSite = { id: string; name: string; role: Role; project: string | null; cover: string | null };

// One Supabase client and user per request; pages redirect when signed out.
export const session = cache(async () => {
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (!data.user) redirect("/auth/login");
  return { db, user: data.user };
});

// Sites where the caller is staff (site member or head of the site's org).
export const staffSites = cache(async (): Promise<StaffSite[]> => {
  const { db, user } = await session();
  const [sites, members, heads, projects] = await Promise.all([
    db.from("sites").select("id,name,org_id,project_id,cover_url").order("name"),
    db.from("site_members").select("site_id,role").eq("user_id", user.id),
    db.from("org_heads").select("org_id").eq("user_id", user.id),
    db.from("projects").select("id,name"),
  ]);
  if (sites.error || members.error || heads.error || projects.error) throw Error("load_sites");
  const roleOf = new Map(members.data.map((m) => [m.site_id, m.role as Role]));
  const headOrgs = new Set(heads.data.map((h) => h.org_id));
  const projectName = new Map(projects.data.map((p) => [p.id, p.name]));
  return sites.data.flatMap((s) => {
    const role: Role | undefined = headOrgs.has(s.org_id) ? "chief" : roleOf.get(s.id);
    return role ? [{ id: s.id, name: s.name, role, project: projectName.get(s.project_id) ?? null, cover: s.cover_url }] : [];
  });
});

export const isManager = (role: Role) => role === "chief" || role === "site_head";

// Display names for people the caller works with (RLS limits the rows).
export async function namesOf(ids: (string | null | undefined)[]) {
  const want = [...new Set(ids.filter(Boolean))] as string[];
  if (!want.length) return new Map<string, string>();
  const { db } = await session();
  const { data } = await db.from("profiles").select("id,display_name").in("id", want);
  return new Map((data ?? []).map((p) => [p.id, p.display_name]));
}

export async function staffSite(id: string) {
  return (await staffSites()).find((s) => s.id === id) ?? null;
}
