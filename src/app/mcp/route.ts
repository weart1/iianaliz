import { hosted, origin } from '@/server/accounts';
import { bearer } from '@/server/links';
import { serve } from '@/server/mcp';

/** Вход для Claude. На своём компьютере ключ не нужен: сервер слышит только сам себя. */
async function mcp(req: Request) {
  const who = hosted() ? await bearer(req) : null;
  if (who === undefined) return Response.json({ error: 'invalid_token' }, { status: 401, headers: { 'cache-control': 'no-store', 'www-authenticate': `Bearer ${req.headers.has('authorization') ? 'error="invalid_token", ' : ''}resource_metadata="${origin(req)}/.well-known/oauth-protected-resource/mcp"` } });
  return serve(req, who, origin(req));
}
export { mcp as GET, mcp as POST, mcp as DELETE };
