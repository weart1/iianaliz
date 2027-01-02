import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { grab } from '../src/server/grab';

type H = (req: Request, c: { params: Promise<never> }) => Promise<Response>;
const S = 'https://app.example', VER = 'v'.repeat(50), CH = createHash('sha256').update(VER).digest('base64url'), CLOUD = 'https://claude.ai/api/mcp/auth_callback', LOCAL = 'http://localhost:3118/callback';
let dir = '', sql: typeof import('../src/server/db').sql, oauth: Record<string, H>, mcp: H, links: Record<string, H>, auth: Record<string, H>, proxy: typeof import('../src/proxy').proxy, enter: typeof import('../src/server/accounts').enter; const mails: string[] = [];
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-mcp-')); delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1', APP_HOST: 'app.example', RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.c' }); (globalThis as { __worker?: boolean }).__worker = true;
  vi.stubGlobal('fetch', async (_: string, o: { body: string }) => { mails.push(JSON.parse(o.body).text.match(/#t=(\S+)/)[1]); return Response.json({}); });
  ({ sql } = await import('../src/server/db')); ({ enter } = await import('../src/server/accounts')); oauth = await import('../src/app/api/oauth/[step]/route') as never; mcp = (await import('../src/app/mcp/route')).POST as never; links = await import('../src/app/api/links/route') as never; auth = await import('../src/app/api/auth/[step]/route') as never; ({ proxy } = await import('../src/proxy'));
});
afterAll(async () => { vi.unstubAllGlobals(); delete process.env.APP_HOST; await rm(dir, { recursive: true, force: true }); });

const at = (h: H, step: string, method = 'GET', o: { q?: string; ck?: string; body?: BodyInit; type?: string } = {}) => h(new Request(`${S}/x${o.q ? `?${o.q}` : ''}`, { method, body: o.body, headers: { cookie: o.ck ?? '', ...(o.type ? { 'content-type': o.type } : {}) } }), { params: Promise.resolve({ step } as never) });
const user = async (email: string) => { const e = await enter({ email }); return { ck: `upvertly_session=${e.token}`, project: e.project }; };
const reg = async (uri: string, name = 'Claude Code') => (await (await at(oauth.POST, 'register', 'POST', { body: JSON.stringify({ redirect_uris: [uri], client_name: name }) })).json()).client_id as string;
const query = (client: string, to: string, over: Record<string, string> = {}) => new URLSearchParams({ response_type: 'code', client_id: client, redirect_uri: to, code_challenge: CH, code_challenge_method: 'S256', state: 'st', resource: `${S}/mcp`, ...over }).toString();
const code = async (ck: string, q: string) => { const r = await at(oauth.POST, 'approve', 'POST', { ck, body: JSON.stringify({ query: q }) }); return new URL((await r.json()).to).searchParams; };
const token = (f: Record<string, string>) => at(oauth.POST, 'token', 'POST', { body: new URLSearchParams(f) });
const join = async (ck: string) => { const c = await reg(LOCAL), q = await code(ck, query(c, LOCAL)); return { client: c, ...await (await token({ grant_type: 'authorization_code', code: q.get('code')!, client_id: c, redirect_uri: LOCAL, code_verifier: VER })).json() as { access_token: string; refresh_token: string } }; };
const rpc = (t: string, method: string, params: object = {}) => mcp(new Request(`${S}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), { params: Promise.resolve({} as never) });
const body = async (r: Response) => { const t = await r.text(); return JSON.parse(t.startsWith('{') ? t : t.split('\n').find(l => l.startsWith('data: {'))!.slice(6)); };
const call = async (t: string, name: string, args: object = {}) => { const r = (await body(await rpc(t, 'tools/call', { name, arguments: args }))).result as { isError?: boolean; content: { type: string; text: string }[] }; return { bad: !!r.isError, text: r.content[0].text, all: r.content, json: () => JSON.parse(r.content[0].text) }; };

describe('подключение Claude', () => {
  it('без ключа говорит, где войти, и описывает вход', async () => {
    const r = await rpc('', 'tools/list'); expect(r.status).toBe(401); expect(r.headers.get('www-authenticate')).toBe(`Bearer resource_metadata="${S}/.well-known/oauth-protected-resource/mcp"`); expect((await rpc('nope', 'tools/list')).headers.get('www-authenticate')).toContain('invalid_token');
    expect(await (await at(oauth.GET, 'resource')).json()).toMatchObject({ resource: `${S}/mcp`, authorization_servers: [S] }); expect(await (await at(oauth.GET, 'server')).json()).toMatchObject({ issuer: S, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] });
  });
  it('чужому сайту доступ не отдаём ни при регистрации, ни по поддельному номеру', async () => {
    for (const u of ['https://evil.example/cb', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'http://localhost.evil.example/cb', 'http://localhost@evil.example/cb', 'javascript:alert(1)', 'https://claude.ai/other']) expect((await at(oauth.POST, 'register', 'POST', { body: JSON.stringify({ redirect_uris: [u] }) })).status, u).toBe(400);
    const { ck } = await user('e@x.example'), fake = Buffer.from(JSON.stringify({ n: 'Claude', r: ['https://evil.example/cb'] })).toString('base64url'), ok = await reg(CLOUD);
    for (const q of [query(fake, 'https://evil.example/cb'), query(ok, 'https://evil.example/cb'), query(ok, LOCAL), query(ok, CLOUD, { code_challenge_method: 'plain' }), query(ok, CLOUD, { code_challenge: '' }), query(ok, CLOUD, { resource: 'https://other.example/mcp' })]) { expect((await at(oauth.GET, 'ask', 'GET', { q, ck })).status).toBe(400); expect((await at(oauth.POST, 'approve', 'POST', { ck, body: JSON.stringify({ query: q }) })).status).toBe(400); }
    expect((await at(oauth.POST, 'approve', 'POST', { body: JSON.stringify({ query: query(ok, CLOUD) }) })).status).toBe(401);
  });
  it('программа на компьютере не может назваться Claude из облака, порт может смениться', async () => {
    const { ck } = await user('n@x.example'), c = await reg('http://127.0.0.1/callback', 'Claude <b>'), r = await (await at(oauth.GET, 'ask', 'GET', { ck, q: query(c, 'http://127.0.0.1:5555/callback') })).json(); expect(r).toMatchObject({ app: 'Claude b', local: true, email: 'n@x.example' }); expect(new URL(r.deny).searchParams.get('error')).toBe('access_denied');
    expect((await at(oauth.GET, 'ask', 'GET', { ck, q: query(c, 'http://127.0.0.1:5555/other') })).status).toBe(400);
  });
  it('после входа по письму возвращает к вопросу о доступе', async () => {
    const q = query(await reg(CLOUD), CLOUD), r = await at(oauth.GET, 'ask', 'GET', { q }); expect(r.status).toBe(401); const next = r.headers.getSetCookie().find(c => c.startsWith('upvertly_next='))!.split(';')[0];
    await at(auth.POST, 'email', 'POST', { body: JSON.stringify({ email: 'back@x.example' }) }); const v = await at(auth.POST, 'verify', 'POST', { ck: next, body: JSON.stringify({ token: mails.at(-1) }) }); expect((await v.json()).to).toBe(`/connect?${q}`); expect(v.headers.getSetCookie().some(c => c.startsWith('upvertly_next=;'))).toBe(true);
  });
  it('код работает один раз и только с правильным ключом проверки, повтор отключает доступ', async () => {
    const { ck } = await user('c@x.example'), c = await reg(LOCAL), q = await code(ck, query(c, LOCAL)), f = { grant_type: 'authorization_code', code: q.get('code')!, client_id: c, redirect_uri: LOCAL, code_verifier: VER }; expect(q.get('state')).toBe('st'); expect(q.get('iss')).toBe(S);
    for (const bad of [{ code_verifier: 'w'.repeat(50) }, { redirect_uri: 'http://localhost:1/callback' }, { client_id: await reg(CLOUD) }]) { const r = await token({ ...f, ...bad }); expect(r.status).toBe(400); expect((await r.json()).error).toBe('invalid_grant'); }
    const t = await (await token(f)).json(); expect((await rpc(t.access_token, 'tools/list')).status).toBe(200); expect((await token(f)).status).toBe(400); expect((await rpc(t.access_token, 'tools/list')).status).toBe(401);
  });
  it('ключ обновляется, потерянный ответ можно повторить, старый ключ отключает подключение', async () => {
    const { ck } = await user('r@x.example'), a = await join(ck), f = { grant_type: 'refresh_token', refresh_token: a.refresh_token, client_id: a.client }, b = await (await token(f)).json(); expect((await rpc(b.access_token, 'tools/list')).status).toBe(200); expect((await token(f)).status).toBe(200);
    await sql("update mcp_tokens set used_at=now() - interval '5 minutes' where used_at is not null and kind='refresh'"); expect((await token(f)).status).toBe(400); expect((await rpc(b.access_token, 'tools/list')).status).toBe(401);
    expect((await (await token({ grant_type: 'password' })).json()).error).toBe('unsupported_grant_type');
  });
  it('старый и новый способ связи, понятные инструменты', async () => {
    const t = (await join((await user('p@x.example')).ck)).access_token, i = await body(await rpc(t, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })); expect(i.result.serverInfo.name).toBe('upvertly'); expect(i.result.instructions.length).toBeLessThan(4096);
    const { tools } = (await body(await rpc(t, 'tools/list'))).result; expect(tools.map((x: { name: string }) => x.name)).toEqual(expect.arrayContaining(['list_products', 'analyze_page', 'analyze_ad', 'get_analysis', 'get_brief', 'show_suggestion', 'mark_suggestion', 'update_product'])); for (const x of tools) { expect(x.annotations.readOnlyHint, x.name).toBeTypeOf('boolean'); expect(x.description.length).toBeGreaterThan(20); }
  });
  it('видит только свой кабинет, тратит страницы тарифа и не тратит их дважды', async () => {
    const u = await user('own@x.example'), o = await user('other@x.example'), t = (await join(u.ck)).access_token, x = (await join(o.ck)).access_token;
    await call(t, 'update_product', { sells: 'Tea', country: 'Spain' }); const p = (await call(t, 'list_products')).json(); expect(p.products).toHaveLength(1); expect(p.products[0].market).toEqual(['Product: Tea', 'Country: Spain']); expect((await call(x, 'list_products')).text).not.toContain('Tea');
    setTimeout(() => void sql("update runs set state='failed', error='Closed' where state='queued'"), 1500);
    const two = await Promise.all([call(t, 'analyze_page', { kind: 'landing', pages: [{ url: 'shop.example' }] })]); expect(two[0].json()).toMatchObject({ state: 'failed', error: 'Closed' }); const { id } = two[0].json();
    await sql("update runs set state='running' where id=$1", [id]); setTimeout(() => void sql("update runs set state='failed' where id=$1", [id]), 700); expect((await call(t, 'analyze_page', { kind: 'landing', pages: [{ url: 'https://shop.example/' }] })).json().id).toBe(id);
    expect((await sql('select 1 from runs where project_id=$1', [u.project]))).toHaveLength(1);
    for (const [n, a] of [['get_analysis', { id }], ['get_brief', { id }], ['mark_suggestion', { id, suggestion: 'a', status: 'done' }], ['list_analyses', { product: u.project }], ['update_product', { product: u.project, name: 'x' }]] as const) { const r = await call(x, n, a); expect(r.bad, n).toBe(true); expect(r.text).toMatch(/not found/); }
    expect((await call(t, 'analyze_page', { kind: 'landing', pages: [{ url: 'http://127.0.0.1/' }] })).text).toContain('not available from the internet'); expect((await call(t, 'analyze_ad', { pictures: ['https://a.example/a.png'] })).bad).toBe(true);
  }, 20_000);
  it('отключение и удаление кабинета закрывают доступ сразу, чужое подключение не отключить', async () => {
    const a = await user('a1@x.example'), b = await user('b1@x.example'), t = await join(a.ck), list = async () => (await (await at(links.GET, '', 'GET', { ck: a.ck })).json()).items as { id: number; app: string }[], [l] = await list(); expect(l.app).toBe('Claude Code');
    expect((await at(links.DELETE, '', 'DELETE', { ck: b.ck, body: JSON.stringify({ id: l.id }) })).status).toBe(404); expect((await at(links.DELETE, '', 'DELETE', { ck: a.ck, body: JSON.stringify({ id: l.id }) })).status).toBe(200); expect((await rpc(t.access_token, 'tools/list')).status).toBe(401); expect(await list()).toEqual([]);
    const n = await join(a.ck); await at(oauth.POST, 'revoke', 'POST', { body: new URLSearchParams({ token: n.refresh_token }) }); expect((await rpc(n.access_token, 'tools/list')).status).toBe(401);
    const k = await join(a.ck); await sql("delete from accounts where email='a1@x.example'"); expect((await rpc(k.access_token, 'tools/list')).status).toBe(401);
  });
  it('защита адресов: программам без источника можно, чужим страницам нельзя', async () => {
    const go = async (p: string, h: Record<string, string>) => (await proxy(new NextRequest(`${S}${p}`, { method: 'POST', headers: { host: 'app.example', ...h } }))).status, form = { 'content-type': 'application/x-www-form-urlencoded' };
    expect(await go('/mcp', { 'content-type': 'application/json' })).toBe(200); expect(await go('/mcp', { origin: 'https://claude.ai' })).toBe(200); expect(await go('/mcp', { origin: 'https://evil.example' })).toBe(403); expect(await go('/mcp', { origin: 'null' })).toBe(403); expect(await go('/api/oauth/token', form)).toBe(200); expect(await go('/api/oauth/approve', { 'content-type': 'application/json' })).toBe(403); expect(await go('/api/runs', form)).toBe(403);
  });
});

describe('картинка по ссылке', () => {
  it('не пускает во внутреннюю сеть, в том числе через переадресацию, и держит размер', async () => {
    for (const u of ['http://127.0.0.1/a.png', 'http://169.254.169.254/latest', 'http://localhost/a', 'file:///etc/passwd', 'http://[::1]/']) await expect(grab(u), u).rejects.toThrow();
    const s = createServer((q, r) => q.url === '/go' ? r.writeHead(302, { location: 'http://10.0.0.1/' }).end() : q.url === '/big' ? r.end(Buffer.alloc(5000)) : q.url === '/no' ? r.writeHead(404).end() : r.end('ok')); await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok)); const root = `http://localhost:${(s.address() as AddressInfo).port}`, { parseUrl } = await import('../src/engine/safety'), reach = { parse: (u: string) => u.startsWith(root) ? new URL(u) : parseUrl(u), ok: () => true };
    expect(String(await grab(`${root}/a`, 100, reach))).toBe('ok'); await expect(grab(`${root}/big`, 1000, reach)).rejects.toThrow('too large'); await expect(grab(`${root}/go`, 100, reach)).rejects.toThrow('not available'); await expect(grab(`${root}/no`, 100, reach)).rejects.toThrow('could not download'); await expect(grab(`${root}/a`, 100, { ...reach, ok: () => false })).rejects.toThrow(); s.close();
  });
});
