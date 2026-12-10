import { useEffect } from "react";

/** Installed copies keep the app shell and images after the first visit. Dev preview stays uncached so edits show immediately. */
export function PwaCache() {
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}
