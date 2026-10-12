// app/api/[...path]/route.ts
// Server-side proxy to the Matjari backend.
// The browser calls /api/* on THIS app only → no CORS, no mixed content, no localhost from the browser.
// Target: the hosted backend in production, localhost:3001 in development (BACKEND_URL overrides).

import { NextRequest, NextResponse } from "next/server";

// Which backend to talk to:
//   production  → the hosted backend below (zero configuration on deploy)
//   development → your local backend on :3001, so `npm run dev` just works
// BACKEND_URL always overrides both (e.g. a staging backend, or
// BACKEND_URL=http://127.0.0.1:3001 when running a local production build).
const LOCAL_BACKEND = "http://127.0.0.1:3001";
const DEFAULT_BACKEND =
  process.env.NODE_ENV === "production" ? "https://opalex1234.vercel.app" : LOCAL_BACKEND;

const BACKEND_URL = (process.env.BACKEND_URL?.trim() || DEFAULT_BACKEND).replace(/\/+$/, "");
const TIMEOUT_MS = Number(process.env.BACKEND_TIMEOUT_MS ?? 20000);

export const dynamic = "force-dynamic";
// Vercel kills functions at 10s by default; give a slow backend room. The
// upstream fetch is still capped by TIMEOUT_MS above, so this is an upper bound.
export const maxDuration = 30;

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const incoming = new URL(request.url);
  const target = `${BACKEND_URL}/api/${path.join("/")}${incoming.search}`;

  const headers = new Headers();
  const authorization = request.headers.get("authorization");
  if (authorization) headers.set("authorization", authorization);
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  headers.set("accept", request.headers.get("accept") ?? "application/json");
  headers.set("x-forwarded-for", request.headers.get("x-forwarded-for") ?? "");
  headers.set("x-proxy-origin", incoming.origin);

  const method = request.method;
  const hasBody = method !== "GET" && method !== "HEAD";

  let body: BodyInit | undefined;
  if (hasBody) {
    try {
      const buffer = await request.arrayBuffer();
      if (buffer.byteLength > 0) body = buffer;
    } catch {
      body = undefined;
    }
  }

  try {
    const upstream = await fetch(target, {
      method,
      headers,
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // The API answers JSON (or CSV for exports) — never HTML. An HTML body means
    // something in front of the backend intercepted the request (e.g. Vercel
    // Deployment Protection, a CDN challenge or a login wall). Surface that
    // clearly instead of letting the app choke on "<!DOCTYPE html>".
    const upstreamContentType = upstream.headers.get("content-type") ?? "";
    if (upstreamContentType.includes("text/html")) {
      return NextResponse.json(
        {
          success: false,
          error: `الخادم (${BACKEND_URL}) أعاد صفحة HTML بدل بيانات JSON — غالبًا الحماية مفعّلة على النشر، أو المسار غير موجود.`,
          code: "BACKEND_BAD_RESPONSE",
          upstream_status: upstream.status,
          hint: "افتح رابط الخادم في المتصفح: إن ظهرت صفحة تسجيل دخول (Vercel Protection) فعّل الوصول العام أو استعمل رمز حماية مناسب.",
        },
        { status: 502 }
      );
    }

    const responseHeaders = new Headers();
    const upstreamType = upstream.headers.get("content-type");
    if (upstreamType) responseHeaders.set("content-type", upstreamType);
    const disposition = upstream.headers.get("content-disposition");
    if (disposition) responseHeaders.set("content-disposition", disposition);
    responseHeaders.set("cache-control", "no-store");

    const payload = await upstream.arrayBuffer();
    return new NextResponse(payload, { status: upstream.status, headers: responseHeaders });
  } catch (error: any) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return NextResponse.json(
      {
        success: false,
        error: timedOut
          ? "انتهت مهلة الاتصال بالخادم"
          : `تعذّر الوصول إلى الخادم (${BACKEND_URL}). تأكد من تشغيل الباك-إند.`,
        code: "BACKEND_UNREACHABLE",
        hint:
          BACKEND_URL === LOCAL_BACKEND
            ? "شغّل الباك-إند على المنفذ 3001، أو اضبط متغيّر البيئة BACKEND_URL."
            : `تحقّق من الخادم المضبوط في BACKEND_URL (${BACKEND_URL}).`,
      },
      { status: 503 }
    );
  }
}

export async function GET(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxy(request, context);
}
export async function POST(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxy(request, context);
}
export async function PUT(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxy(request, context);
}
export async function PATCH(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxy(request, context);
}
export async function DELETE(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  return proxy(request, context);
}
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": "authorization, content-type, accept",
      "access-control-max-age": "86400",
    },
  });
}
