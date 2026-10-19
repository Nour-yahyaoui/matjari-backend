export class ApiError extends Error {constructor(message:string,public status:number){super(message);}}
export async function api<T>(path:string,method='GET',body?:unknown,key?:string):Promise<T> {
 let response:Response;
 let data:Record<string,unknown>;
 try {
  response=await fetch(`/api/${path}`,{method,headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
  data=await response.json();
 } catch { throw new ApiError('Connection interrupted. Retry changes only with the same request key.',503); }
 if(!response.ok||!data.success)throw new ApiError(String(data.error||'Something went wrong'),response.status);
 return data as T;
}
export const amount=(n:number=0)=>new Intl.NumberFormat('en-TN',{minimumFractionDigits:3,maximumFractionDigits:3}).format(n/1000);
export const decimal=(n:number=0)=>(n/1000).toFixed(3);
export const date=(n:number)=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Tunis'}).format(new Date(n*1000));
