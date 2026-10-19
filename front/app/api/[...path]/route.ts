import { NextRequest, NextResponse } from 'next/server';
import { routeAllowed, mayRetry } from '@/lib/gateway.mjs';
const cookie = 'matjari_session';
const primary = (process.env.ACTIX_API_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const fallback = (process.env.FALLBACK_API_URL || 'https://opalex1234.vercel.app').replace(/\/$/, '');
const json = (error: string, status: number) => NextResponse.json({success:false,error}, {status, headers:{'Cache-Control':'no-store'}});
async function handle(req: NextRequest, context: {params:Promise<{path:string[]}>}) {
  const path = (await context.params).path.join('/');
  if (!routeAllowed(path,req.method)) return json('This action is not available in this application',404);
  if (req.method !== 'GET' && req.headers.get('origin') !== req.nextUrl.origin) return json('Invalid request origin',403);
  const token = req.cookies.get(cookie)?.value;
  if (!token && path !== 'auth/login') return json('Please sign in',401);
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > 65536) return json('Request too large',413);
  const body = req.method === 'GET' ? undefined : await req.text();
  if (body && Buffer.byteLength(body) > 65536) return json('Request too large',413);
  const headers: Record<string,string> = {'Content-Type':'application/json'};
  if (token) headers.Authorization = `Bearer ${token}`;
  const send = (base:string) => fetch(`${base}/api/${path}${req.nextUrl.search}`, {method:req.method, headers, body, cache:'no-store', redirect:'error', signal:AbortSignal.timeout(15000)});
  try {
    // Select a healthy upstream BEFORE a mutation. Never retry a mutation after dispatch.
    let base = primary;
    try { const h = await fetch(`${primary}/api/health`, {cache:'no-store',signal:AbortSignal.timeout(2000)}); if(!h.ok) base=fallback; } catch { base=fallback; }
    let response:Response;
    try { response=await send(base); }
    catch (e) { if(req.method !== 'GET' || base === fallback) throw e; base=fallback; response=await send(base); }
    if (base === primary && mayRetry(req.method,response.status)) { base=fallback; response=await send(base); }
    if (response.status>=500) return json('Service unavailable. Check history before retrying any change.',502);
    const data=await response.json();
    const result=NextResponse.json(path === 'auth/login' && data.success ? {success:true,user:data.user} : data, {status:response.status, headers:{'Cache-Control':'no-store','X-Service':base===primary?'actix':'fallback'}});
    if (path==='auth/login' && data.success && typeof data.token==='string') {
      result.cookies.set(cookie,data.token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:43200});
    }
    if (path==='auth/logout' && response.ok) result.cookies.delete(cookie);
    return result;
  } catch { return json('Connection failed. Check history before retrying a sale or other change.',502); }
}
export {handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE};
