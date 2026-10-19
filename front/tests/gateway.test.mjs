import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeAllowed,originAllowed} from '../lib/gateway.mjs';
const id='10203040-1111-2222-3333-123456789abc';
test('customer ordering is blocked but flat order management remains',()=>{assert.equal(routeAllowed('orders','POST'),false);assert.equal(routeAllowed('orders/flat','POST'),true);assert.equal(routeAllowed(`orders/${id}/status`,'PATCH'),true);assert.equal(routeAllowed('orders','GET'),true);});
test('no admin, customer registration or arbitrary upstream access',()=>{for(const path of ['admin/stores','../products','https://evil.test','auth/client/register','test','employees/unknown'])assert.equal(routeAllowed(path,'POST'),false);});
test('only supported methods are exposed',()=>{assert.equal(routeAllowed('auth/register','POST'),true);assert.equal(routeAllowed('auth/login','GET'),false);assert.equal(routeAllowed('sales','DELETE'),false);assert.equal(routeAllowed(`sales/${id}`,'DELETE'),true);});
test('mutations require exact same origin',()=>{assert.equal(originAllowed(null,'https://store.test'),false);assert.equal(originAllowed('https://evil.test','https://store.test'),false);assert.equal(originAllowed('https://store.test','https://store.test'),true);});
