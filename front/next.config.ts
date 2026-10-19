import type { NextConfig } from 'next';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const config: NextConfig = {
  poweredByHeader: false,
  output: 'standalone',
  turbopack: {root: path.dirname(fileURLToPath(import.meta.url))},
  allowedDevOrigins: ['*.e2b.app'],
  async headers() { return [{source:'/:path*', headers:[
    {key:'X-Content-Type-Options',value:'nosniff'},
    {key:'Referrer-Policy',value:'same-origin'},
    {key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'},
    {key:'Content-Security-Policy',value:"default-src 'self'; script-src 'self' 'unsafe-inline'"+(process.env.NODE_ENV==='development'?" 'unsafe-eval'":"")+"; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'"},
  ]}]; },
};
export default config;
