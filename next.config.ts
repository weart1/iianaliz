import type { NextConfig } from 'next';

const config: NextConfig = {
  // Next.js в режиме разработки сам пишет в проект файл AGENTS.md. Нам он не нужен.
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'playwright', 'sharp'],
  poweredByHeader: false,
  headers: async () => [{ source: '/:path*', headers: [{ key: 'x-frame-options', value: 'DENY' }, { key: 'x-content-type-options', value: 'nosniff' }, { key: 'referrer-policy', value: 'no-referrer' }] }]
};
export default config;
