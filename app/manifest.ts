import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/config";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.name} · ${BRAND.descriptor}`,
    short_name: BRAND.name,
    description: BRAND.tagline,
    start_url: "/",
    display: "standalone",
    background_color: "#08070d",
    theme_color: "#9945ff",
    icons: [
      { src: "/brand/miokuri-avatar-256.webp", sizes: "256x256", type: "image/webp" },
      { src: "/brand/miokuri-avatar-512.webp", sizes: "512x512", type: "image/webp" },
    ],
  };
}
