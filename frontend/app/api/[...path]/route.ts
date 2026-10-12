// app/api/[...path]/route.ts
// Server-side proxy to the Matjari backend.
// The browser calls /api/* on THIS app only → no CORS, no mixed content, no localhost from the browser.
// Override the target with BACKEND_URL (default http://127.0.0.1:3001).

import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = (process.env.BACKEND_URL ?? "http://127.0.0.1:3001").replace(/\/$/, "");
const TIMEOUT_MS = Number(process.env.BACKEND_TIMEOUT_MS ?? 20000);

export const dynamic = "force-dynamic";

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
        hint: "شغّل الباك-إند على المنفذ 3001، أو اضبط متغيّر البيئة BACKEND_URL.",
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
