import type { NextConfig } from 'next';

const config: NextConfig = {
  // Next.js в режиме разработки сам пишет в проект файл AGENTS.md. Нам он не нужен.
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['@electric-sql/pglite', 'pg', 'playwright', 'sharp'],
  poweredByHeader: false,
  // По этим адресам Claude узнаёт, где и как входить.
  rewrites: async () => [['oauth-protected-resource', 'resource'], ['oauth-authorization-server', 'server']].flatMap(([from, to]) => ['', '/mcp'].map(end => ({ source: `/.well-known/${from}${end}`, destination: `/api/oauth/${to}` }))),
  headers: async () => [{ source: '/:path*', headers: [{ key: 'x-frame-options', value: 'DENY' }, { key: 'x-content-type-options', value: 'nosniff' }, { key: 'referrer-policy', value: 'no-referrer' }] }]
};
export default config;
