"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { listDrafts } from "@/lib/draft-store";
import { flushOutbox } from "@/lib/outbox";
import { Icon } from "@/lib/icons";
import { translator, type Lang } from "@/lib/i18n";

// Mounted on every signed-in page: registers the offline cache, sends queued
// entries when the app opens or the connection returns, and shows how many
// entries are still only on this device.
export function OfflineSync({ lang }: { lang: Lang }) {
  const t = translator(lang);
  const [waiting, setWaiting] = useState(0);
  const [online, setOnline] = useState(true);

  const tick = useCallback(async () => {
    const db = createClient();
    // Offline, reading the session can fail (a token refresh needs the
    // network); fall back to the account last seen in this tab.
    let userId: string | undefined;
    try { userId = (await db.auth.getSession()).data.session?.user.id; } catch { /* offline */ }
    if (userId) sessionStorage.setItem("doonasite:user", userId);
    else userId = sessionStorage.getItem("doonasite:user") ?? undefined;
    if (!userId) return;
    try {
      if (navigator.onLine) await flushOutbox(db, userId);
      const left = await listDrafts(userId);
      setWaiting(left.filter((d) => d.stage === "queued" || d.stage === "translate").length);
    } catch {
      /* IndexedDB unavailable (private mode): nothing queued */
    }
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    setOnline(navigator.onLine);
    const up = () => { setOnline(true); void tick(); };
    const down = () => setOnline(false);
    const poke = () => void tick();
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    window.addEventListener("doonasite:outbox", poke);
    document.addEventListener("visibilitychange", poke);
    void tick();
    const timer = setInterval(poke, 60_000);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.removeEventListener("doonasite:outbox", poke);
      document.removeEventListener("visibilitychange", poke);
      clearInterval(timer);
    };
  }, [tick]);

  if (online && waiting === 0) return null;
  return (
    <Link href="/outbox" className={"net-pill " + (online ? "attention" : "offline")} role="status">
      <Icon name={online ? "upload" : "alert"} size={16} />
      {!online && <span>{t("outbox.offline")}</span>}
      {waiting > 0 && <span>{t("outbox.waiting", { count: String(waiting) })}</span>}
    </Link>
  );
}
