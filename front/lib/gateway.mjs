// Fixed, server-side upstreams only. No caller-controlled URL or credential forwarding.
export function routeAllowed(path, method) {
  if (!/^[a-z0-9/-]+$/i.test(path) || path.includes('..')) return false;
  if (path === 'auth/login' || path === 'auth/logout') return method === 'POST';
  if (path === 'auth/validate-session') return method === 'GET';
  if (path.startsWith('orders')) return (path === 'orders' && method === 'GET') || (path === 'orders/flat' && method === 'POST');
  return /^(products|sales|stock|clients|employees|debts|stores|dashboard|financials|reports)(\/[a-z0-9-]+)*$/i.test(path) && ['GET','POST','PUT','PATCH','DELETE'].includes(method);
}
export function mayRetry(method, status) { return method === 'GET' && [502,503,504].includes(status); }
