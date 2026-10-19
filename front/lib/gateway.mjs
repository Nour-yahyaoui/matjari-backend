// Customer ordering remains in Rust, but cannot be called through this frontend.
export function routeAllowed(path, method) {
  if (!/^[a-z0-9/-]+$/i.test(path) || path.includes('..')) return false;
  if (['auth/login','auth/register','auth/logout','auth/password'].includes(path)) return method === 'POST';
  if (path === 'auth/validate-session') return method === 'GET';
  const uuid = '[a-f0-9-]{36}';
  const rules = [
    ['products', ['GET','POST']], [`products/${uuid}`,['PATCH','DELETE']],
    ['stock',['GET','POST']], ['stock/movements',['GET']], ['stock/damage',['POST']],
    ['sales',['GET','POST']], [`sales/${uuid}`,['GET','DELETE']],
    ['clients',['GET','POST']], ['employees',['GET','POST']], [`employees/${uuid}`,['PATCH','DELETE']],
    ['debts',['GET','POST']], [`debts/${uuid}/pay`,['POST']],
    ['stores',['GET','POST']], [`stores/${uuid}`,['PATCH']], [`stores/${uuid}/switch`,['POST']],
    ['dashboard/stats',['GET']],['dashboard/global',['GET']],['reports/daily',['GET']],['audit',['GET']],
    ['orders',['GET']],['orders/flat',['POST']], [`orders/${uuid}`,['GET']],
    [`orders/${uuid}/(status|price)`,['PATCH']],
  ];
  return rules.some(([pattern,methods]) => new RegExp(`^${pattern}$`, 'i').test(path) && methods.includes(method));
}
export function originAllowed(origin, expected) { return Boolean(origin && expected && origin === expected); }
