import { NEXT, hosted, origin, setCookie } from '@/server/accounts';
import { fail, handle, json } from '@/server/http';
import { OAuthError, SCOPE, approve, ask, mcpUrl, register, revoke, token } from '@/server/links';

type C = { params: Promise<{ step: string }> };
/** Ошибки для программ: код по стандарту, подробности сбоя только в журнал. */
async function plain(fn: () => Promise<Response>) {
  try { return await fn(); } catch (e) {
    if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, e.status); if (e instanceof SyntaxError) return json({ error: 'invalid_request', error_description: 'The body is not valid JSON' }, 400);
    console.error(e); return json({ error: 'server_error' }, 500);
  }
}
const form = async (req: Request) => { if (Number(req.headers.get('content-length')) > 20_000) throw new OAuthError('invalid_request', 'Too large', 413); return new URLSearchParams(await req.text()); };

export const GET = (req: Request, c: C) => handle(async () => {
  const { step } = await c.params, me = origin(req); if (!hosted()) return fail('Not found', 404);
  if (step === 'resource') return json({ resource: mcpUrl(req), authorization_servers: [me], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Upvertly' });
  if (step === 'server') return json({ issuer: me, authorization_endpoint: `${me}/connect`, token_endpoint: `${me}/api/oauth/token`, registration_endpoint: `${me}/api/oauth/register`, revocation_endpoint: `${me}/api/oauth/revoke`, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], revocation_endpoint_auth_methods_supported: ['none'], scopes_supported: [SCOPE], authorization_response_iss_parameter_supported: true });
  if (step === 'ask') {
    const q = new URL(req.url).searchParams, r = await handle(async () => json(await ask(req, q)));
    // После входа человек вернётся к этому же вопросу.
    if (r.status === 401 && q.toString().length < 3000) r.headers.append('set-cookie', setCookie(req, NEXT, Buffer.from(q.toString()).toString('base64url'), 1800)); return r;
  }
  return fail('Not found', 404);
});
export const POST = async (req: Request, c: C) => {
  const { step } = await c.params; if (!hosted()) return fail('Not found', 404);
  if (step === 'approve') return handle(async () => json(await approve(req, new URLSearchParams(String((await req.json()).query)))));
  if (step === 'register') return plain(async () => { if (Number(req.headers.get('content-length')) > 20_000) throw new OAuthError('invalid_client_metadata', 'Too large', 413); return json(register(await req.json()), 201); });
  if (step === 'token') return plain(async () => { const r = json(await token(await form(req))); r.headers.set('pragma', 'no-cache'); return r; });
  if (step === 'revoke') return plain(async () => { await revoke(await form(req)); return new Response(null, { status: 200 }); });
  return fail('Not found', 404);
};
