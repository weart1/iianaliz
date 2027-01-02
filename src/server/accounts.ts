import { createHash, randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { can } from '../admin/shared';
import { UserError, parseUrl } from '../engine/safety';
import { COOKIE as ADMIN, Denied, guard } from './auth';
import { stopPaying } from './billing';
import { sql, tx } from './db';
import { note } from './journal';
import { idsOf } from './products';
import { createRun, getProfile } from './runs';
import { track } from './track';
import { PROJECT, SHOTS, seen } from './training';

export const SESSION = 'upvertly_session', OAUTH = 'upvertly_oauth', NEXT = 'upvertly_next', PRODUCT = 'upvertly_product', DAYS = 30;
const LINK_MIN = 20;
/** Нет входа в кабинет. */
export class SignedOut extends Denied { constructor() { super('Please log in', 401); this.name = 'SignedOut'; } }
/** На своём компьютере входа нет: кабинет один. На открытом адресе вход обязателен. */
export const hosted = () => !!process.env.APP_HOST;
const digest = (t: string) => createHash('sha256').update(t).digest('hex'), secret = () => randomBytes(32).toString('base64url');
export const cookie = (req: Request, name: string) => req.headers.get('cookie')?.split(/;\s*/).find(c => c.startsWith(`${name}=`))?.slice(name.length + 1) || undefined;

export const google = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
export const github = () => !!(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
export const mail = () => !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
/** Первый адрес из APP_HOST главный: на него ведут письма и возвращает Google. */
export const origin = (req: Request) => hosted() ? `https://${process.env.APP_HOST!.split(',')[0].trim()}` : `http://${req.headers.get('host')}`;
export const setCookie = (req: Request, name: string, value: string, seconds: number) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${origin(req).startsWith('https') ? '; Secure' : ''}`;

/** Метка для страницы: кабинет только что создан. Её читает и сразу стирает пиксель рекламы. */
export const newcomer = (req: Request, id: string) => setCookie(req, 'upvertly_new', id, 600).replace('; HttpOnly', '');

type Account = { id: number; email: string; name: string; google_sub: string | null; github_id: string | null };
async function account(req: Request) {
  const t = cookie(req, SESSION); if (!t) return null;
  return (await sql<Account>('select a.* from account_sessions s join accounts a on a.id=s.account_id where s.token=$1 and s.expires_at > now()', [digest(t)]))[0] ?? null;
}
/** Чей это кабинет. null: владелец платформы, в том числе на своём компьютере. */
export async function owner(req: Request): Promise<Account | null> {
  if (!hosted()) return null; const a = await account(req); if (a) return a;
  const t = cookie(req, ADMIN), me = t && await guard(t).catch(() => null); if (me && me.role === 'owner') return null; throw new SignedOut();
}
/** Продукт, с которым работает запрос. Чужой или удалённый номер в cookie ничего не откроет. */
export async function workspace(req: Request): Promise<string> {
  const a = await owner(req); if (!a) await getProfile(PROJECT);
  const ids = await idsOf(a?.id ?? null), want = cookie(req, PRODUCT); return want && ids.includes(want) ? want : ids[0];
}
/** Продукт, которому принадлежит анализ. Ссылка на анализ открывается, даже если выбран другой продукт того же кабинета. */
export async function holder(req: Request, run: string): Promise<string> {
  return homeOf((await owner(req))?.id ?? null, run);
}
export async function homeOf(account: number | null, run: string): Promise<string> {
  const [r] = await sql<{ project_id: string }>('select r.project_id from runs r join projects p on p.id=r.project_id where r.id=$1 and p.account_id is not distinct from $2', [run, account]); return r?.project_id ?? '';
}
export async function whoami(req: Request): Promise<{ id: string | null; email: string | null; name: string | null; hosted: boolean }> { const a = await owner(req); return { id: a ? String(a.id) : null, email: a?.email ?? null, name: a?.name || null, hosted: hosted() }; }

/** Снимок видят хозяин кабинета и проверяющие, если это кабинет владельца или клиент дал согласие. */
export async function maySee(req: Request, run: string) {
  if (await holder(req, run).catch(e => { if (e instanceof Denied) return ''; throw e; })) return true;
  const t = cookie(req, ADMIN), me = t && await guard(t).catch(() => null); return !!me && can(me.role, 'review') && await seen(run);
}

// ---------- Вход ----------
type Person = { email: string; name?: string; via?: { col: 'google_sub' | 'github_id'; id: string; sure: boolean } };
/** Находит или создаёт кабинет и открывает сеанс. Адрес почты к этому моменту уже подтверждён. */
export async function enter(p: Person) {
  const email = p.email.trim().toLowerCase(), g = p.via;
  let fresh = false; const a = await tx(async q => {
    await q('select pg_advisory_xact_lock(hashtext($1))', [email]);
    let [a] = g ? await q<Account>(`select * from accounts where ${g.col}=$1`, [g.id]) : [];
    if (!a) {
      [a] = await q<Account>('select * from accounts where email=$1', [email]);
      if (a && g) {
        // За чужой домен Google и GitHub могли проверить почту очень давно: тогда в готовый кабинет пускаем только прежним способом.
        if (a[g.col] || !g.sure) throw new UserError(`This email already has an account. Sign in with ${a.google_sub && g.col !== 'google_sub' ? 'Google' : a.github_id && g.col !== 'github_id' ? 'GitHub' : 'an email link'}.`);
        await q(`update accounts set ${g.col}=$2 where id=$1`, [a.id, g.id]);
      }
      if (!a) { fresh = true; [a] = await q<Account>('insert into accounts(email,google_sub,github_id,name) values ($1,$2,$3,$4) returning *', [email, g?.col === 'google_sub' ? g.id : null, g?.col === 'github_id' ? g.id : null, (p.name ?? '').slice(0, 120)]); await q('insert into projects(id,account_id,profile) values ($1,$2,$3)', [randomBytes(8).toString('hex'), a.id, '{}']); }
    }
    await q('update accounts set last_at=now() where id=$1', [a.id]); return a;
  });
  const token = secret(); await sql('delete from account_sessions where expires_at < now()'); await sql(`insert into account_sessions(token,account_id,expires_at) values ($1,$2, now() + interval '${DAYS} days')`, [digest(token), a.id]);
  await track(a.id, fresh ? 'account_created' : 'account_signed_in', { method: g ? (g.col === 'google_sub' ? 'google' : 'github') : 'email' });
  return { token, fresh, project: (await idsOf(a.id))[0] };
}
/** Если человек оставил ссылку на главной, разбор начинается сразу после входа. */
export async function landOn(project: string, page: string) {
  if (!page) return '/'; try { return `/run/${await createRun({ kind: 'landing', device: 'phone', title: '', steps: [{ title: '', url: page, visits: null }] }, false, project)}`; } catch (e) { if (!(e instanceof UserError)) console.error(e); return '/new'; }
}
/** Человек входил, чтобы подключить Claude: возвращаем его к этому вопросу. Адрес всегда наш, меняются только параметры. */
export const resumeTo = (req: Request, to: string) => { const n = cookie(req, NEXT); return n ? `/connect?${new URLSearchParams(Buffer.from(n, 'base64url').toString())}` : to; };
export const pageOf = (raw: string | null | undefined) => { try { return raw?.trim() ? parseUrl(raw.slice(0, 2000)).href : ''; } catch { return ''; } };
export async function leave(req: Request) { const t = cookie(req, SESSION); if (t) await sql('delete from account_sessions where token=$1', [digest(t)]); }
export async function removeAccount(req: Request) {
  const a = await account(req); if (!a) throw new SignedOut(); await stopPaying(a.id);
  const runs = await sql<{ id: string }>('select id from runs where project_id in (select id from projects where account_id=$1)', [a.id]);
  await sql('delete from login_links where email=$1', [a.email]); await sql('delete from accounts where id=$1', [a.id]);
  for (const r of runs) await rm(path.join(SHOTS, r.id), { recursive: true, force: true }); await note(null, 'Клиент удалил кабинет', `Анализов: ${runs.length}`);
  await track(a.id, 'account_deleted', { analyses_count: runs.length });
}

// ---------- Письмо со ссылкой ----------
export async function sendLink(req: Request, email: string, page: string) {
  if (!mail()) throw new UserError('Email sign-in is not available yet.');
  const ip = hosted() ? req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || '-' : '-', to = email.toLowerCase();
  await sql("delete from login_links where created_at < now() - interval '1 day'");
  const [c] = await sql<{ mine: number; ip: number; all: number }>("select count(*) filter (where email=$1 and created_at > now() - interval '1 hour')::int as mine, count(*) filter (where ip=$2 and created_at > now() - interval '1 hour')::int as ip, count(*)::int as all from login_links", [to, ip]);
  if (c.mine >= 5 || c.ip >= 20 || c.all >= (Number(process.env.MAILS_PER_DAY) || 500)) throw new UserError('Too many sign-in emails. Please try again in an hour.');
  const token = secret(); await sql(`insert into login_links(token,email,page,ip,expires_at) values ($1,$2,$3,$4, now() + interval '${LINK_MIN} minutes')`, [digest(token), to, page, ip]);
  // Ключ стоит после решётки: он не попадает в журналы серверов.
  const link = `${origin(req)}/login#t=${token}`;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject: 'Your Upvertly sign-in link', text: `Open this link to sign in to Upvertly:\n${link}\n\nIt works once and expires in ${LINK_MIN} minutes. If you did not ask for it, ignore this email.`, html: `<div style="font:16px/1.5 Arial,sans-serif;color:#101010;max-width:460px"><h2 style="font-weight:600">Sign in to Upvertly</h2><p><a href="${link}" style="display:inline-block;background:#101010;color:#fff;text-decoration:none;padding:12px 22px;border-radius:99px">Sign in</a></p><p style="color:#5c5c5c">The link works once and expires in ${LINK_MIN} minutes. If you did not ask for it, ignore this email.</p></div>` }) }).catch(() => null);
  if (!r?.ok) { console.error('Письмо не отправлено:', r ? `${r.status} ${(await r.text()).slice(0, 300)}` : 'нет ответа'); await sql('delete from login_links where token=$1', [digest(token)]); throw new UserError('We could not send the email. Please try again later.'); }
}
export async function useLink(token: string) {
  const [l] = await sql<{ email: string; page: string }>('update login_links set used=true where token=$1 and not used and expires_at > now() returning email, page', [digest(token)]); if (!l) throw new UserError('This link has expired or was already used. Request a new one.');
  const e = await enter({ email: l.email }); return { token: e.token, fresh: e.fresh, to: await landOn(e.project, l.page) };
}

// ---------- Google: код + PKCE + state + nonce ----------
const back = (req: Request) => `${origin(req)}/api/auth/callback`;
export function googleStart(req: Request, page: string) {
  const [state, verifier, nonce] = [secret(), secret(), secret()];
  const q = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: back(req), response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, keep: [state, verifier, nonce, Buffer.from(page).toString('base64url')].join('.') };
}
export async function googleBack(req: Request, q: URLSearchParams) {
  const [state, verifier, nonce, page = ''] = (cookie(req, OAUTH) ?? '').split('.'), code = q.get('code');
  if (!state || q.get('state') !== state || !code) throw new UserError('Google sign-in was cancelled or expired. Please try again.');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: back(req), grant_type: 'authorization_code', code_verifier: verifier }) }).catch(() => null);
  const bad = (why: string): never => { console.error('Вход через Google не удался:', why); throw new UserError('Google sign-in did not work. Please try again.'); };
  if (!r?.ok) return bad(r ? `${r.status} ${(await r.text()).slice(0, 300)}` : 'нет ответа');
  // Ответ пришёл прямо от Google по HTTPS, поэтому подпись по стандарту OpenID проверять не нужно, а поля нужно.
  const { id_token = '' } = await r.json() as { id_token?: string }; let c: Record<string, unknown>; try { c = JSON.parse(Buffer.from(id_token.split('.')[1], 'base64url').toString()); } catch { return bad('непонятный ответ'); }
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(String(c.iss)) || c.aud !== process.env.GOOGLE_CLIENT_ID || Number(c.exp) * 1000 < Date.now() || c.nonce !== nonce || !c.sub) return bad('поля не сошлись');
  if (c.email_verified !== true || typeof c.email !== 'string') throw new UserError('Your Google email is not verified.');
  const e = await enter({ email: c.email, name: typeof c.name === 'string' ? c.name : '', via: { col: 'google_sub', id: String(c.sub), sure: /@gmail\.com$/i.test(c.email) || !!c.hd } });
  return { token: e.token, fresh: e.fresh, to: await landOn(e.project, pageOf(Buffer.from(page, 'base64url').toString())) };
}

// ---------- GitHub: код + PKCE + state. Ключ доступа нужен один раз, чтобы узнать почту, и нигде не хранится ----------
const gitBack = (req: Request) => `${origin(req)}/api/auth/github-callback`;
export function githubStart(req: Request, page: string) {
  const [state, verifier] = [secret(), secret()];
  const q = new URLSearchParams({ client_id: process.env.GITHUB_CLIENT_ID!, redirect_uri: gitBack(req), scope: 'user:email', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
  return { url: `https://github.com/login/oauth/authorize?${q}`, keep: ['github', state, verifier, Buffer.from(page).toString('base64url')].join('.') };
}
export async function githubBack(req: Request, q: URLSearchParams) {
  const [way, state, verifier, page = ''] = (cookie(req, OAUTH) ?? '').split('.'), code = q.get('code');
  if (way !== 'github' || !state || q.get('state') !== state || !code) throw new UserError('GitHub sign-in was cancelled or expired. Please try again.');
  const ask = async <T>(what: string, url: string, o: RequestInit): Promise<T> => {
    const r = await fetch(url, { ...o, signal: AbortSignal.timeout(15_000) }).catch(() => null), d = r?.ok ? await r.json().catch(() => null) : null;
    // Об ошибке с кодом GitHub сообщает в теле ответа со статусом 200.
    if (!d || d.error) { console.error('Вход через GitHub не удался:', what, d?.error ?? r?.status ?? 'нет ответа'); throw new UserError('GitHub sign-in did not work. Please try again.'); }
    return d as T;
  };
  const { access_token } = await ask<{ access_token?: string }>('ключ', 'https://github.com/login/oauth/access_token', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: process.env.GITHUB_CLIENT_ID!, client_secret: process.env.GITHUB_CLIENT_SECRET!, code, redirect_uri: gitBack(req), code_verifier: verifier }) });
  const headers = { accept: 'application/vnd.github+json', authorization: `Bearer ${access_token}` };
  const [me, mails] = await Promise.all([ask<{ id?: number; name?: string | null; login?: string }>('человек', 'https://api.github.com/user', { headers }), ask<{ email: string; primary: boolean; verified: boolean }[]>('почта', 'https://api.github.com/user/emails', { headers })]);
  const main = Array.isArray(mails) ? mails.find(m => m.primary && m.verified) : undefined;
  if (!me.id) throw new UserError('GitHub sign-in did not work. Please try again.');
  if (!main) throw new UserError('Your main GitHub email is not verified. Confirm it on GitHub and try again.');
  const e = await enter({ email: main.email, name: me.name || me.login || '', via: { col: 'github_id', id: String(me.id), sure: false } });
  return { token: e.token, fresh: e.fresh, to: await landOn(e.project, pageOf(Buffer.from(page, 'base64url').toString())) };
}
