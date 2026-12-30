import type { NextConfig } from 'next';

const config: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'playwright', 'sharp'],
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: [{ key: 'x-frame-options', value: 'DENY' }, { key: 'x-content-type-options', value: 'nosniff' }, { key: 'referrer-policy', value: 'no-referrer' }] }]
};
export default config;
