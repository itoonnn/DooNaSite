// Server-side language of the current request: the "lang" cookie set on this
// device (also before sign-in), else the signed-in user's profile, else Thai.
import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { isLang, LANG_TAGS, translator, type Lang } from "@/lib/i18n";

export const getLang = cache(async (): Promise<Lang> => {
  const fromCookie = (await cookies()).get("lang")?.value;
  if (isLang(fromCookie)) return fromCookie;
  const db = await createClient();
  const { data } = await db.auth.getUser();
  if (data.user) {
    const { data: p } = await db.from("profiles").select("ui_lang").eq("id", data.user.id).maybeSingle();
    if (isLang(p?.ui_lang)) return p.ui_lang;
  }
  return "th";
});

export const getT = cache(async () => translator(await getLang()));

// Dates and times in the viewer's language (Thai keeps the Buddhist calendar).
export const getFmt = cache(async () => {
  const tag = LANG_TAGS[await getLang()];
  const zone = "Asia/Bangkok";
  return {
    date: (value: string, style: "full" | "medium" = "full") =>
      new Date(value + "T12:00:00Z").toLocaleDateString(tag, { timeZone: zone, dateStyle: style }),
    time: (iso: string) => new Date(iso).toLocaleTimeString(tag, { timeZone: zone, hour: "2-digit", minute: "2-digit" }),
  };
});
