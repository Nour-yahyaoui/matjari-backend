import { NextRequest, NextResponse } from 'next/server';
import { routeAllowed, originAllowed } from '@/lib/gateway.mjs';
const cookie = 'matjari_session';
const upstream = (process.env.ACTIX_API_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const json = (error:string,status:number) => NextResponse.json({success:false,error},{status,headers:{'Cache-Control':'no-store'}});
async function handle(req:NextRequest, context:{params:Promise<{path:string[]}>}) {
 const path=(await context.params).path.join('/');
 if(!routeAllowed(path,req.method)) return json('This action is not available',404);
 const publicOrigin=process.env.APP_ORIGIN || req.nextUrl.origin;
 if(req.method!=='GET' && !originAllowed(req.headers.get('origin'),publicOrigin)) return json('Invalid request origin',403);
 const token=req.cookies.get(cookie)?.value;
 if(!token && !['auth/login','auth/register'].includes(path)) return json('Please sign in',401);
 if(Number(req.headers.get('content-length')||0)>65536) return json('Request too large',413);
 try {
  // Bound streamed bodies too; content-length is not a trusted size limit.
  let body:string|undefined;
  if(req.method!=='GET') {
   const reader=req.body?.getReader(); let size=0;const chunks:Uint8Array[]=[];
   if(reader) while(true) {const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536){await reader.cancel();return json('Request too large',413);}chunks.push(value);}
   body=Buffer.concat(chunks).toString('utf8');
  }
  const headers:Record<string,string>={'Content-Type':'application/json'};
  if(token)headers.Authorization=`Bearer ${token}`;
  const key=req.headers.get('idempotency-key');if(key)headers['Idempotency-Key']=key;
  // One upstream, one attempt. No dependency on the original Next.js backend.
  const response=await fetch(`${upstream}/api/${path}${req.nextUrl.search}`,{method:req.method,headers,body,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
  if(response.status>=500)return json('Service unavailable. Retry changes only with the same request key.',502);
  const data=await response.json();
  const authResponse=['auth/login','auth/register'].includes(path);
  if(authResponse&&data.success&&(typeof data.token!=='string'||!data.user))return json('Invalid authentication response',502);
  const result=NextResponse.json(authResponse&&data.success?{success:true,user:data.user}:data,{status:response.status,headers:{'Cache-Control':'no-store'}});
  if(authResponse&&data.success)result.cookies.set(cookie,data.token,{httpOnly:true,secure:new URL(publicOrigin).protocol==='https:',sameSite:'strict',path:'/',maxAge:43200});
  if(path==='auth/logout'&&response.ok)result.cookies.delete(cookie);
  if(response.status===401&&!authResponse)result.cookies.delete(cookie);
  return result;
 }catch{return json('Cannot reach the Rust service. Check its connection and retry with the same request key.',502);}
}
export {handle as GET,handle as POST,handle as PATCH,handle as DELETE};
