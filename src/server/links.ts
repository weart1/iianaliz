import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { UserError } from '../engine/safety';
import { COOKIE as ADMIN, guard } from './auth';
import { cookie, hosted, origin, owner } from './accounts';
import { sql, tx, type Sql } from './db';

/** Вход для Claude: OAuth 2.1 с PKCE. Ключ даёт доступ только к одному кабинету, его можно отозвать в любой момент. */
export const SCOPE = 'upvertly';
const ACCESS_MIN = 60, REFRESH_DAYS = 60, CODE_MIN = 5;
const digest = (t: string) => createHash('sha256').update(t).digest('hex'), secret = () => randomBytes(32).toString('base64url');
export const mcpUrl = (req: Request) => `${origin(req)}/mcp`;

/** Ответ об ошибке по RFC 6749. */
export class OAuthError extends Error { constructor(public code: string, message: string, public status = 400) { super(message); } }

// Коды отдаём только приложениям Claude и программам на компьютере самого человека. Иначе чужой сайт мог бы назваться Claude и выманить доступ.
const CLOUD = new Set(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']);
const loop = (s: string) => { try { const u = new URL(s); return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) && !u.username && !u.password && !u.hash ? u : null; } catch { return null; } };
const fits = (s: string) => CLOUD.has(s) || !!loop(s);
/** У программы на компьютере порт каждый раз новый, поэтому его не сравниваем (RFC 8252). */
const same = (a: string, b: string) => { if (a === b) return true; const x = loop(a), y = loop(b); return !!x && !!y && x.hostname === y.hostname && x.pathname === y.pathname && x.search === y.search; };

const Client = z.object({ n: z.string().max(80), r: z.array(z.string().max(300)).min(1).max(5) });
/** Номер приложения сам хранит его адреса. Секрета в нём нет: адреса всё равно проверяются по списку выше, а база не растёт от чужих запросов. */
export function register(body: unknown) {
  const p = z.object({ redirect_uris: z.array(z.string().max(300)).min(1).max(5), client_name: z.string().default('') }).safeParse(body);
  if (!p.success) throw new OAuthError('invalid_client_metadata', 'redirect_uris is required'); if (!p.data.redirect_uris.every(fits)) throw new OAuthError('invalid_redirect_uri', 'Only Claude and apps on your own computer can connect');
  const name = p.data.client_name.replace(/[^\p{L}\p{N} .()_-]/gu, '').trim().slice(0, 60);
  return { client_id: Buffer.from(JSON.stringify({ n: name, r: p.data.redirect_uris })).toString('base64url'), client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: p.data.redirect_uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
}
const clientOf = (id: string) => { try { const c = Client.parse(JSON.parse(Buffer.from(id, 'base64url').toString())); return c.r.every(fits) ? c : null; } catch { return null; } };

/** Проверяет просьбу о доступе. Пока адрес возврата не проверен, никуда не отправляем. */
function asked(req: Request, q: URLSearchParams) {
  const g = (k: string) => q.get(k) ?? '', c = clientOf(g('client_id')), to = g('redirect_uri'), res = g('resource').replace(/\/$/, '');
  if (!c || !fits(to) || !c.r.some(r => same(r, to))) throw new UserError('This connection link is not valid. Start again from Claude.');
  if (g('response_type') !== 'code' || g('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(g('code_challenge')) || g('state').length > 2000) throw new UserError('This connection link is incomplete. Start again from Claude.');
  if (res && res !== mcpUrl(req) && res !== origin(req)) throw new UserError('This connection link is for another site.');
  const back = (p: Record<string, string>) => { const u = new URL(to); for (const [k, v] of Object.entries({ ...p, ...(q.has('state') ? { state: g('state') } : {}), iss: origin(req) })) u.searchParams.set(k, v); return u.href; };
  return { client: g('client_id'), to, challenge: g('code_challenge'), back, app: CLOUD.has(to) ? 'Claude' : c.n || 'An app', local: !CLOUD.has(to) };
}
/** Что показать на странице подтверждения. */
export async function ask(req: Request, q: URLSearchParams) { const a = asked(req, q), who = await owner(req); return { app: a.app, local: a.local, email: who?.email ?? 'Owner account', deny: a.back({ error: 'access_denied' }) }; }

const put = (q: Sql, t: string, link: number, kind: string, client: string, minutes: number, redirect = '', challenge = '') => q("insert into mcp_tokens(token,link_id,kind,client,redirect,challenge,expires_at) values ($1,$2,$3,$4,$5,$6, now() + $7::int * interval '1 minute')", [digest(t), link, kind, client, redirect, challenge, minutes]);
export async function approve(req: Request, q: URLSearchParams) {
  const a = asked(req, q), who = await owner(req), member = who ? null : (await guard(cookie(req, ADMIN))).id, code = secret();
  await tx(async s => {
    await s("delete from mcp_tokens where expires_at < now()"); await s("delete from mcp_links l where created_at < now() - interval '1 hour' and not exists (select 1 from mcp_tokens where link_id=l.id)");
    const [l] = await s<{ id: number }>('insert into mcp_links(account_id,member_id,app) values ($1,$2,$3) returning id', [who?.id ?? null, member, a.app]); await put(s, code, l.id, 'code', a.client, CODE_MIN, a.to, a.challenge);
  });
  return { to: a.back({ code }) };
}

async function pair(q: Sql, link: number, client: string) {
  const access = secret(), refresh = secret(); await put(q, access, link, 'access', client, ACCESS_MIN); await put(q, refresh, link, 'refresh', client, REFRESH_DAYS * 1440);
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MIN * 60, refresh_token: refresh, scope: SCOPE };
}
type Row = { link_id: number; client: string; redirect: string; challenge: string; old: boolean | null };
export async function token(f: URLSearchParams) {
  const g = (k: string) => f.get(k) ?? '', type = g('grant_type'), code = type === 'authorization_code', given = digest(code ? g('code') : g('refresh_token'));
  if (!code && type !== 'refresh_token') throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
  const no = new OAuthError('invalid_grant', 'This sign-in has expired. Connect again');
  // Отзыв украденного доступа должен сохраниться, поэтому ошибку бросаем уже после записи.
  const r = await tx(async q => {
    const [t] = await q<Row>("select link_id, client, redirect, challenge, used_at < now() - interval '2 minutes' as old, used_at from mcp_tokens where token=$1 and kind=$2 and expires_at > now() for update", [given, code ? 'code' : 'refresh']) as (Row & { used_at: unknown })[]; if (!t || t.client !== g('client_id')) return null;
    // Код второй раз или давно заменённый ключ: возможно, его украли. Отключаем это подключение целиком.
    // Две минуты запаса нужны, когда ответ с новым ключом потерялся по дороге.
    if (t.used_at && (code || t.old)) { await q('delete from mcp_links where id=$1', [t.link_id]); return null; }
    if (code) { const made = Buffer.from(createHash('sha256').update(g('code_verifier')).digest('base64url')), want = Buffer.from(t.challenge); if (g('redirect_uri') !== t.redirect || made.length !== want.length || !timingSafeEqual(made, want)) return null; }
    await q('update mcp_tokens set used_at=coalesce(used_at,now()) where token=$1', [given]); return pair(q, t.link_id, t.client);
  });
  if (!r) throw no; return r;
}
export async function revoke(f: URLSearchParams) { await sql("delete from mcp_links where id=(select link_id from mcp_tokens where token=$1 and kind <> 'code')", [digest(f.get('token') ?? '')]); }

/** Чей кабинет открывает ключ. undefined: ключ не подходит, null: кабинет владельца платформы. */
export async function bearer(req: Request): Promise<number | null | undefined> {
  const t = req.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]; if (!t) return undefined;
  const [l] = await sql<{ id: number; account_id: number | null }>("select l.id, l.account_id from mcp_tokens t join mcp_links l on l.id=t.link_id left join members m on m.id=l.member_id where t.token=$1 and t.kind='access' and t.expires_at > now() and (l.account_id is not null or (m.active and m.role='owner'))", [digest(t)]); if (!l) return undefined;
  await sql("update mcp_links set last_at=now() where id=$1 and (last_at is null or last_at < now() - interval '1 minute')", [l.id]); return l.account_id;
}

export type Links = { url: string; hosted: boolean; items: { id: number; app: string; at: string; last: string | null }[] };
export async function links(req: Request): Promise<Links> {
  const a = await owner(req), rows = await sql<{ id: number; app: string; created_at: string; last_at: string | null }>("select id, app, created_at, last_at from mcp_links l where account_id is not distinct from $1 and exists (select 1 from mcp_tokens where link_id=l.id and kind='refresh' and expires_at > now()) order by id desc", [a?.id ?? null]);
  return { url: mcpUrl(req), hosted: hosted(), items: rows.map(r => ({ id: r.id, app: r.app, at: new Date(r.created_at).toISOString(), last: r.last_at && new Date(r.last_at).toISOString() })) };
}
export async function unlink(req: Request, id: number) { const a = await owner(req); return (await sql('delete from mcp_links where id=$1 and account_id is not distinct from $2 returning id', [id, a?.id ?? null])).length > 0; }
