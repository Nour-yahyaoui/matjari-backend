import type { MetadataRoute } from "next";

/**
 * Web app manifest: makes the app installable on Android/iOS home screens,
 * which matters for a mobile-first shop tool (opens without browser chrome).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "متجري — إدارة المتجر",
    short_name: "متجري",
    description:
      "نقطة بيع، مخزون بالباركود، طلبات، ديون، موظفون وتقارير مالية — تعمل على الهاتف والحاسوب.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    dir: "rtl",
    lang: "ar",
    background_color: "#FDFBF7",
    theme_color: "#FDFBF7",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
