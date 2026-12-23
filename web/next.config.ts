import path from 'node:path';
import type { NextConfig } from 'next';

// The browser only ever talks to this site. /api is passed on to the backend, so the sign-in cookie
// is first-party and no CORS rules are needed.
const config: NextConfig = {
  transpilePackages: ['@cleo/shared'],
  turbopack: { root: path.join(__dirname, '..') },
  output: 'standalone',
  agentRules: false,
  outputFileTracingRoot: path.join(__dirname, '..'),
  rewrites: async () => [{ source: '/api/:path*', destination: `${process.env.API_URL ?? 'http://localhost:8000'}/:path*` }],
};
export default config;
