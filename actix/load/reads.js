import http from 'k6/http';
import {check, fail} from 'k6';
import exec from 'k6/execution';
import {Rate} from 'k6/metrics';

const base = (__ENV.BASE_URL || 'http://127.0.0.1:8080').replace(/\/$/, '');
const rate = Number(__ENV.RATE || 5);
if (!Number.isInteger(rate) || rate < 1) throw new Error('RATE must be a positive integer');
if (rate > 8 && __ENV.ALLOW_RATE_LIMIT_TEST !== 'true') {
  throw new Error('One user is limited to 600 requests/minute. Keep RATE <= 8, or explicitly set ALLOW_RATE_LIMIT_TEST=true to test rejection behavior.');
}
const businessFailures = new Rate('business_failures');
const rateLimited = new Rate('rate_limited');
const paths = ['/products?limit=25', '/stock?limit=25', '/sales?limit=25', '/dashboard/stats'];

export const options = {
  scenarios: {
    reads: {
      executor: 'constant-arrival-rate',
      rate,
      timeUnit: '1s',
      duration: __ENV.DURATION || '2m',
      preAllocatedVUs: Number(__ENV.VUS || 5),
      maxVUs: Number(__ENV.MAX_VUS || 30),
      gracefulStop: '15s',
    },
  },
  thresholds: {
    'http_req_failed{phase:load}': ['rate<0.01'],
    'http_req_duration{phase:load}': [`p(95)<${Number(__ENV.P95_MS || 500)}`],
    business_failures: ['rate<0.01'],
    rate_limited: ['rate==0'],
    dropped_iterations: ['count==0'],
    checks: ['rate>0.99'],
  },
};

function json(response) {
  try { return response.json(); } catch { return null; }
}

export function setup() {
  const health = http.get(`${base}/api/health`, {timeout: '10s', tags: {phase: 'setup'}});
  if (health.status !== 200 || json(health)?.service !== 'matjari-actix') {
    fail('BASE_URL must point to the standalone Rust API, not the frontend or original backend.');
  }
  if (__ENV.TOKEN) return {token: __ENV.TOKEN, ownsSession: false};
  if (!__ENV.PHONE || !__ENV.PASSWORD) fail('Provide PHONE and PASSWORD for a test manager, or an existing TOKEN.');
  // Authenticate once. Logging in per iteration measures Argon2/rate limits, not application throughput.
  const response = http.post(`${base}/api/auth/login`, JSON.stringify({
    phone: __ENV.PHONE, password: __ENV.PASSWORD, role: __ENV.ROLE || 'manager',
  }), {headers: {'Content-Type': 'application/json'}, timeout: '15s', tags: {phase: 'setup'}});
  const data = json(response);
  if (response.status !== 200 || !data?.success || typeof data.token !== 'string') {
    fail(`Test login failed (HTTP ${response.status}); check credentials, account state and login rate limits.`);
  }
  return {token: data.token, ownsSession: true};
}

export default function(data) {
  // Exactly one HTTP request per iteration: RATE is requests/second, not user count.
  const path = paths[exec.scenario.iterationInTest % paths.length];
  const response = http.get(`${base}/api${path}`, {
    headers: {Authorization: `Bearer ${data.token}`}, timeout: '10s',
    tags: {phase: 'load', name: `GET /api${path.split('?')[0]}`},
  });
  const body = json(response);
  const ok = response.status === 200 && body?.success === true;
  businessFailures.add(!ok);
  rateLimited.add(response.status === 429);
  check(response, {'HTTP 200': r => r.status === 200, 'success=true': () => body?.success === true});
}

export function teardown(data) {
  if (data?.ownsSession) {
    http.post(`${base}/api/auth/logout`, '{}', {
      headers: {Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json'},
      timeout: '10s', tags: {phase: 'teardown'},
    });
  }
}
