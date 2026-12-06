"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { session } from "@/lib/data";
import { isLang, type MessageKey } from "@/lib/i18n";

export type InviteResult = { link?: string; email?: string; error?: MessageKey } | null;

function errorOf(message: string | undefined): MessageKey {
  if (message?.includes("invalid_email")) return "team.errEmail";
  if (message?.includes("task_taken")) return "team.errTaken";
  if (message?.includes("not_allowed") || message?.includes("not_self")) return "team.errAllowed";
  return "team.errFailed";
}

// Creates (or replaces) an invite and returns the link to share. The token is
// only ever shown here; the database keeps its hash.
export async function inviteAction(_: InviteResult, form: FormData): Promise<InviteResult> {
  const { db } = await session();
  const site = String(form.get("site") ?? "");
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const role = String(form.get("role") ?? "");
  const task = String(form.get("task") ?? "") || null;
  const lang = String(form.get("lang") ?? "th");
  const chosen = isLang(lang) ? lang : "th";
  const { data, error } = role === "chief"
    ? await db.rpc("invite_chief", { p_org: String(form.get("org") ?? ""), p_email: email, p_lang: chosen })
    : await db.rpc("invite_member", { p_site: site, p_email: email, p_role: role, p_assignment: task, p_lang: chosen });
  if (error || typeof data !== "string") return { error: errorOf(error?.message) };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("127.0.0.1") || host?.startsWith("localhost") ? "http" : "https");
  revalidatePath(`/sites/${site}/team`);
  return { link: `${proto}://${host}/auth/join/${data}?lang=${isLang(lang) ? lang : "th"}`, email };
}
