"use client";

import { useEffect } from "react";

/** Registers the offline-shell service worker (secure contexts only: https or localhost). */
export default function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
  return null;
}
