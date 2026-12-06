import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DooNaSite · ดูหน้าไซต์",
    short_name: "DooNaSite",
    description: "รายงานหน้างานก่อสร้าง",
    start_url: "/workspace",
    display: "standalone",
    background_color: "#F4F7FC",
    theme_color: "#172B4D",
    lang: "th",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
