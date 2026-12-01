import type { NextConfig } from "next";

/**
 * Matjari Frontend
 * -----------------
 * The frontend talks to the Matjari backend ONLY through the server-side
 * proxy at /api/* (see app/api/[...path]/route.ts). That means:
 *   - the browser never calls localhost or another origin directly
 *   - no CORS problems, no mixed-content problems
 *   - the backend is never modified
 *
 * Point it at your backend with BACKEND_URL (default: http://127.0.0.1:3001)
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,

  // The backend repo also has a lockfile at the repo root; pin the workspace root
  // so Turbopack never walks outside this app.
  turbopack: { root: process.cwd() },

  // Accept requests coming from the sandbox/preview hosts while running `next dev`.
  allowedDevOrigins: ["*.e2b.app", "*.e2b.dev", "*.vercel.app"],

  async headers() {
    return [
      {
        // Security headers. Note: no X-Frame-Options / frame-ancestors on
        // purpose — the app is meant to be embeddable in previews.
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // The Arabic subsets are content-hashed by name and never change.
        source: "/fonts/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },

  experimental: {
    // keep server actions lean; this app uses plain fetch to the proxy
  },
};

export default nextConfig;
