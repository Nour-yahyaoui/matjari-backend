import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppProviders } from "@/components/providers";

export const metadata: Metadata = {
  title: "متجري — إدارة المتجر",
  description:
    "واجهة متجري: نقطة بيع، مبيعات، طلبات، ديون، مخزون، موظفون، تقارير مالية وإدارة المتاجر.",
  applicationName: "متجري",
  appleWebApp: { capable: true, title: "متجري", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#050807" },
    { media: "(prefers-color-scheme: light)", color: "#f2f8f5" },
  ],
};

/**
 * Applies the stored theme + language before first paint (no flash of the wrong theme).
 * Fonts are the system stack on purpose: Arabic gets a proper Naskh/Kufi fallback and
 * there is no external font request (works offline and inside sandboxes).
 */
const preflight = `
(function () {
  try {
    var theme = localStorage.getItem('matjari.theme') || 'dark';
    var system = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    var resolved = theme === 'system' ? system : theme;
    document.documentElement.setAttribute('data-theme', resolved);
    var lang = localStorage.getItem('matjari.lang') || 'ar';
    document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('lang', lang);
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: preflight }} />
      </head>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
