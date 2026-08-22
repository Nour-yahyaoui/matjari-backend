// instrumentation.ts
// ✅ PRODUCTION FIX: lib/env.ts's validation only ran when a route module
// that happened to import it was first invoked — meaning a misconfigured
// deployment (missing JWT_SECRET, weak ADMIN_PASSWORD, etc.) could serve
// traffic on every OTHER route for an unknown amount of time before anyone
// hit one of the few routes that imported env.ts and the process crashed.
//
// Next.js calls register() once, in the Node.js runtime, when the server
// process actually starts — before it accepts any requests. Importing
// lib/env.ts here forces the whole env schema (including the boot-time
// weak-secret checks) to run at real startup, so a bad deploy fails
// immediately and loudly instead of partially working.

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./lib/env');
  }
}
