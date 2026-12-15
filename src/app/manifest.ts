import type { MetadataRoute } from "next";

/** B2-5 — installable PWA (first step towards the Android product, G7). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "COMMANDER AI",
    short_name: "COMMANDER",
    description: "وكيل ذكاء اصطناعي محلي متعدد المهام — الأمان أولاً",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#050914",
    theme_color: "#050914",
    lang: "ar",
    dir: "rtl",
    categories: ["productivity", "utilities"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
