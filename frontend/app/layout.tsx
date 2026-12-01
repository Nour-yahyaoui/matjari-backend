import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppProviders } from "@/components/providers";

export const metadata: Metadata = {
  title: "متجري — إدارة المتجر",
  description:
    "واجهة متجري: نقطة بيع، مبيعات، طلبات، ديون، مخزون، موظفون، تقارير مالية وإدارة المتاجر.",
  applicationName: "متجري",
  appleWebApp: { capable: true, title: "متجري", statusBarStyle: "default" },
  formatDetection: { telephone: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#FDFBF7",
};

/**
 * Sets language before first paint (no flash of wrong direction).
 * Theme is always light (neo-brutalist cream) — no dark mode toggle.
 */
const preflight = `
(function () {
  try {
    var lang = localStorage.getItem('matjari.lang') || 'ar';
    document.documentElement.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('lang', lang);
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: preflight }} />
      </head>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
