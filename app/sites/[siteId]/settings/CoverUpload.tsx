"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { compress } from "@/lib/draft-store";
import { translator, type Lang } from "@/lib/i18n";
import { Icon } from "@/lib/icons";

// Owner picks a cover photo: downscaled on the device, stored privately, and
// served to the site's team through /api/covers.
export default function CoverUpload({ siteId, lang }: { siteId: string; lang: Lang }) {
  const t = translator(lang);
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");

  async function pick(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setState("busy");
    try {
      const db = createClient();
      const { blob, type } = await compress(file);
      const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
      const name = `${crypto.randomUUID()}.${ext}`;
      const up = await db.storage.from("site-covers").upload(`${siteId}/${name}`, blob, { contentType: type });
      if (up.error) throw up.error;
      const saved = await db.from("sites").update({ cover_url: `/api/covers/${siteId}/${name}` }).eq("id", siteId);
      if (saved.error) throw saved.error;
      setState("done");
      router.refresh();
    } catch {
      setState("error");
    }
  }

  return (
    <div className="section">
      <label className="btn btn-secondary btn-block" aria-disabled={state === "busy"}>
        <Icon name="camera" />{t("manage.coverUpload")}
        <input type="file" accept="image/*" className="visually-hidden" disabled={state === "busy"}
          onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
      </label>
      <p className={state === "done" ? "notice success" : state === "error" ? "notice error" : "visually-hidden"} role="status">
        {state === "done" && <><Icon name="check" />{t("manage.coverSaved")}</>}
        {state === "error" && <><Icon name="alert" />{t("report.error.generic")}</>}
      </p>
    </div>
  );
}
