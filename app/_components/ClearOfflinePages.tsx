"use client";
import { useEffect } from "react";

// On the sign-in page: forget cached pages of whoever used this device before.
export function ClearOfflinePages() {
  useEffect(() => {
    caches?.delete("pages-v1").catch(() => undefined);
    navigator.serviceWorker?.controller?.postMessage("clear-pages");
  }, []);
  return null;
}
