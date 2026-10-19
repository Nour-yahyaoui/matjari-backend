// Run against a fresh Docker Compose instance only, not a live store.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const origin=process.env.SMOKE_ORIGIN||'http://127.0.0.1:3200';
let cookie='';
async function request(path,method='GET',body){
 const response=await fetch(`${origin}/api/${path}`,{method,headers:{Origin:origin,'Content-Type':'application/json','Idempotency-Key':randomUUID(),...(cookie?{Cookie:cookie}:{})},body:body?JSON.stringify(body):undefined});
 const data=await response.json();assert.equal(response.ok,true,`${path}: ${JSON.stringify(data)}`);
 if(path==='auth/register'){cookie=response.headers.get('set-cookie')?.split(';')[0]||'';assert(cookie);assert.equal(data.token,undefined);}
 return data;
}
assert.equal((await fetch(origin)).status,200);
await request('auth/register','POST',{full_name:'Container Test',store_name:'Container Store',phone:'+21671111111',password:'container-test-password-12345'});
const p=await request('products','POST',{name:'Container product',barcode:'TEST',selling_price:'3.500',cost_price:'1.250',initial_quantity:10});
await request('sales','POST',{items:[{product_id:p.id,quantity:2}],payment_method:'cash'});
assert.equal((await request('products')).products[0].current_stock,8);
await request('auth/logout','POST',{});
assert.equal((await fetch(`${origin}/api/auth/validate-session`,{headers:{Cookie:cookie}})).status,401);
console.log('Docker frontend → Rust → SQLite registration/checkout/logout smoke test passed');
