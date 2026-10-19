import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeAllowed,mayRetry} from '../lib/gateway.mjs';
test('customer ordering is inaccessible but staff flat orders remain',()=>{assert.equal(routeAllowed('orders','POST'),false);assert.equal(routeAllowed('orders/flat','POST'),true);assert.equal(routeAllowed('orders','GET'),true);});
test('no admin or arbitrary upstream access',()=>{for(const path of ['admin/stores','../products','https://evil.test','auth/manager/register','test']) assert.equal(routeAllowed(path,'POST'),false);});
test('never retry mutations, auth failures or validation errors',()=>{for(const m of ['POST','PATCH','PUT','DELETE']) assert.equal(mayRetry(m,503),false);assert.equal(mayRetry('GET',401),false);assert.equal(mayRetry('GET',400),false);assert.equal(mayRetry('GET',503),true);});
