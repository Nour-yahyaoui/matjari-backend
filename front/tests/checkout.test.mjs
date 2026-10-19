import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CheckoutAttempt} from '../lib/checkout.mjs';
const key='10000000-1111-2222-3333-123456789abc';
const body=()=>({items:[{product_id:'p',quantity:2}],payment_method:'cash',customer_name:''});
test('checkout gate prevents duplicate dispatch before React rerenders',()=>{
 const a=new CheckoutAttempt();a.begin(body(),key);assert.equal(a.locked,true);assert.throws(()=>a.begin(body(),key));
});
test('network/5xx failure keeps the original key and exact payload',()=>{
 const a=new CheckoutAttempt(),payload=body();a.begin(payload,key);payload.items[0].quantity=100;a.fail(503);
 const retry=a.begin({...body(),payment_method:'debt'},'different-key');assert.equal(retry.key,key);assert.deepEqual(retry.payload,body());
});
test('unknown errors and auth failure after uncertainty do not release the bag',()=>{
 const a=new CheckoutAttempt();a.begin(body(),key);a.fail(undefined);assert.equal(a.uncertain,true);a.begin(body(),key);a.fail(401);assert.equal(a.uncertain,true);
});
test('definite rejection clears a fresh attempt; success explicitly clears it',()=>{
 const a=new CheckoutAttempt();a.begin(body(),key);a.fail(409);assert.equal(a.locked,false);assert.equal(a.key,'');a.begin(body(),key);a.clear();assert.equal(a.locked,false);
});
test('a reload restores an uncertain checkout with the same request key',()=>{
 const a=new CheckoutAttempt();a.restore(key,body());assert.equal(a.locked,true);assert.deepEqual(a.begin({},'other'),{key,payload:body()});assert.throws(()=>new CheckoutAttempt().restore('bad',{}));
});
