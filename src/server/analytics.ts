import { createCipheriv, createDecipheriv, createSign, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Device, PageStat, ServiceId, Traffic } from '../engine/types';
import { SERVICES } from '../engine/traffic';
import { UserError } from '../engine/safety';
import { DATA, sql } from './db';

// ---------- Ключи клиентов. В базе они зашифрованы, а наружу не отдаются никогда ----------
let master: Promise<Buffer> | undefined;
const key = () => master ??= (async () => {
  const f = path.join(DATA, 'secret.key'); await mkdir(DATA, { recursive: true });
  await writeFile(f, randomBytes(32), { flag: 'wx', mode: 0o600 }).catch(e => { if (e.code !== 'EEXIST') throw e; }); return readFile(f);
})().catch(e => { master = undefined; throw e; });
export async function seal(text: string, project: string) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', await key(), iv).setAAD(Buffer.from(project)), body = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); }
export async function unseal(text: string, project: string) {
  const b = Buffer.from(text, 'base64');
  try { const d = createDecipheriv('aes-256-gcm', await key(), b.subarray(0, 12)).setAAD(Buffer.from(project)).setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); }
  catch { throw new UserError('We can no longer read the key. Please connect the service again'); }
}

// ---------- Общее ----------
const DAYS = 30;
export type Settings = Record<string, string>;
type Conn = { service: ServiceId; settings: Settings; secret: string };
/** Какие страницы нужны. Без списка отдаём самые посещаемые. */
type Want = { hosts: string[]; paths: string[] } | null;
export type PageRow = PageStat & { site: string; page: string };
const site = (h: string) => h.toLowerCase().replace(/^www\./, ''), page = (p: string) => { try { p = decodeURI(p); } catch {} return p.length > 1 ? p.replace(/\/+$/, '') || '/' : p; };
const uniq = (a: string[]) => [...new Set(a)];
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

/** Обращаемся только к трём известным адресам, поэтому ключ не уйдёт на чужой сервер. */
async function ask<T>(name: string, url: string, headers: Record<string, string>, body: unknown): Promise<T> {
  const form = body instanceof URLSearchParams;
  const r = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000), headers: { ...headers, 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' }, body: form ? body : JSON.stringify(body) }).catch(() => null);
  if (!r) throw new UserError(`${name} is not responding. Please try later`);
  if (r.ok) return await r.json() as T;
  console.error(`${name}: ${r.status} ${(await r.text().catch(() => '')).slice(0, 300)}`);
  throw new UserError(r.status === 401 || r.status === 403 ? `${name} denied access: check the key and its read permission` : r.status === 404 ? `${name} could not find the project: check its ID` : r.status === 429 ? `${name} asks us to wait: too many requests` : `${name} rejected the request. Check the settings`);
}
/** Складывает варианты одного адреса: с www и без, со слэшем в конце и без. */
function merge(rows: PageRow[]): PageRow[] {
  const by = new Map<string, PageRow>();
  for (const r of rows) {
    const k = `${r.site} ${r.page}`, o = by.get(k); if (!o) { by.set(k, { ...r }); continue; }
    const all = o.visitors + r.visitors, mix = (a: number | null, b: number | null) => a === null ? b : b === null ? a : all ? (a * o.visitors + b * r.visitors) / all : a;
    Object.assign(o, { depth: mix(o.depth, r.depth), seconds: mix(o.seconds, r.seconds), visitors: all, phone: o.phone + r.phone, desktop: o.desktop + r.desktop });
  }
  return [...by.values()].sort((a, b) => b.visitors - a.visitors);
}

// ---------- PostHog ----------
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
async function posthog(c: Conn, want: Want, device: Device): Promise<PageRow[]> {
  const run = async (query: string) => (await ask<{ results: unknown[][] }>('PostHog', `https://${c.settings.region === 'eu' ? 'eu' : 'us'}.posthog.com/api/projects/${c.settings.project}/query/`, { authorization: `Bearer ${c.secret}` }, { query: { kind: 'HogQLQuery', query } })).results ?? [];
  const only = (p: string) => want ? ` and properties.$host in (${want.hosts.map(q)}) and ${p} in (${want.paths.map(q)})` : '', since = `timestamp > now() - interval ${DAYS} day`, prev = 'properties.$prev_pageview_pathname';
  const [seen, deep] = await Promise.all([
    run(`select properties.$host as site, properties.$pathname as page, uniq(person_id) as people, uniqIf(person_id, properties.$device_type = 'Mobile') as phone, uniqIf(person_id, properties.$device_type = 'Desktop') as desktop from events where event = '$pageview' and ${since}${only('properties.$pathname')} group by site, page order by people desc limit 100`),
    want ? run(`select properties.$host as site, ${prev} as page, quantile(0.5)(toFloat(properties.$prev_pageview_max_content_percentage)) as depth, quantile(0.5)(toFloat(properties.$prev_pageview_duration)) as seconds, count() as seen from events where event in ('$pageview','$pageleave') and ${since} and properties.$device_type = ${device === 'phone' ? "'Mobile'" : "'Desktop'"}${only(prev)} group by site, page limit 100`) : []
  ]);
  const n = (v: unknown) => v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);
  return seen.filter(r => r[0] && r[1]).map(r => { const d = deep.find(x => x[0] === r[0] && x[1] === r[1] && Number(x[4]) >= 30); return { site: site(String(r[0])), page: page(String(r[1])), visitors: Number(r[2]), phone: Number(r[3]), desktop: Number(r[4]), depth: d ? n(d[2]) : null, seconds: d ? n(d[3]) : null }; });
}

// ---------- Google Analytics 4 ----------
const TOKEN = 'https://oauth2.googleapis.com/token';
export function serviceKey(raw: string): { client_email: string; private_key: string } {
  try { const k = JSON.parse(raw); if (typeof k.client_email === 'string' && typeof k.private_key === 'string') return k; } catch {}
  throw new UserError('This is not a service account key. Paste the full text of the downloaded JSON file');
}
async function ga4(c: Conn, want: Want): Promise<PageRow[]> {
  const k = serviceKey(c.secret), now = Math.floor(Date.now() / 1000), b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: TOKEN, iat: now, exp: now + 3600 })}`;
  let sign: string; try { sign = createSign('RSA-SHA256').update(head).sign(k.private_key, 'base64url'); } catch { throw new UserError('The Google key is damaged. Download the JSON file again'); }
  const { access_token } = await ask<{ access_token: string }>('Google', TOKEN, {}, new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${sign}` }));
  const list = (fieldName: string, values: string[]) => ({ filter: { fieldName, inListFilter: { values } } });
  type R = { rows?: { dimensionValues: { value: string }[]; metricValues: { value: string }[] }[] };
  const report = (dims: string[], metrics: string[], limit: number) => ask<R>('Google Analytics', `https://analyticsdata.googleapis.com/v1beta/properties/${c.settings.property}:runReport`, { authorization: `Bearer ${access_token}` }, { dateRanges: [{ startDate: `${DAYS}daysAgo`, endDate: 'today' }], dimensions: dims.map(name => ({ name })), metrics: metrics.map(name => ({ name })), orderBys: [{ metric: { metricName: 'totalUsers' }, desc: true }], limit, ...(want ? { dimensionFilter: { andGroup: { expressions: [list('hostName', want.hosts), list('pagePath', want.paths)] } } } : {}) });
  const [all, split] = await Promise.all([report(['hostName', 'pagePath'], ['totalUsers', 'userEngagementDuration'], 100), report(['hostName', 'pagePath', 'deviceCategory'], ['totalUsers'], 400)]);
  return (all.rows ?? []).filter(r => r.dimensionValues[0].value !== '(not set)').map(r => {
    const [h, p] = r.dimensionValues.map(d => d.value), [people, time] = r.metricValues.map(m => Number(m.value)), of = (d: string) => Number(split.rows?.find(x => x.dimensionValues[0].value === h && x.dimensionValues[1].value === p && x.dimensionValues[2].value === d)?.metricValues[0].value ?? 0);
    return { site: site(h), page: page(p), visitors: people, phone: of('mobile'), desktop: of('desktop'), depth: null, seconds: people ? time / people : null };
  });
}

// ---------- Plausible ----------
async function plausible(c: Conn, want: Want): Promise<PageRow[]> {
  const own = site(c.settings.site); if (want && !want.hosts.some(h => site(h) === own || site(h).endsWith(`.${own}`))) return [];
  type R = { results: { dimensions: string[]; metrics: (number | null)[] }[] };
  const get = (dimensions: string[], metrics: string[], limit: number) => ask<R>('Plausible', 'https://plausible.io/api/v2/query', { authorization: `Bearer ${c.secret}` }, { site_id: c.settings.site, date_range: [day(DAYS), day(0)], dimensions, metrics, pagination: { limit, offset: 0 }, ...(want ? { filters: [['is', 'event:page', want.paths]] } : {}) });
  const [all, split] = await Promise.all([get(['event:page'], ['visitors', 'scroll_depth', 'time_on_page'], 100), get(['event:page', 'visit:device'], ['visitors'], 400)]);
  return all.results.map(r => { const p = r.dimensions[0], of = (...d: string[]) => split.results.filter(x => x.dimensions[0] === p && d.includes(x.dimensions[1])).reduce((s, x) => s + Number(x.metrics[0] ?? 0), 0); return { site: own, page: page(p), visitors: Number(r.metrics[0] ?? 0), phone: of('Mobile'), desktop: of('Desktop', 'Laptop'), depth: r.metrics[1] === null || r.metrics[1] === undefined ? null : r.metrics[1] / 100, seconds: r.metrics[2] ?? null }; });
}
const READ = { posthog, ga4, plausible };
const rows = async (c: Conn, want: Want, device: Device = 'phone') => {
  try { return merge(await READ[c.service](c, want, device)); }
  catch (e) { if (e instanceof UserError) throw e; console.error(`${SERVICES[c.service]}: непонятный ответ`, e); throw new UserError(`${SERVICES[c.service]} sent an unexpected reply`); }
};

// ---------- Подключение ----------
type Db = { service: ServiceId; settings: Settings; secret: string; error: string | null; ok_at: Date };
const find = async (p: string) => (await sql<Db>('select * from connections where project_id=$1', [p]))[0];
const open = async (c: Db, p: string): Promise<Conn> => ({ service: c.service, settings: c.settings, secret: await unseal(c.secret, p) });
export type Connection = { service: ServiceId; settings: Settings; error: string | null; at: string };
export async function connection(p: string): Promise<Connection | null> { const c = await find(p); return c ? { service: c.service, settings: c.settings, error: c.error, at: new Date(c.ok_at).toISOString() } : null; }
/** Сначала настоящий запрос: сохраняем только работающее подключение. */
export async function connect(p: string, service: ServiceId, settings: Settings, secret: string) {
  if (service === 'ga4') settings = { ...settings, email: serviceKey(secret).client_email };
  const found = await rows({ service, settings, secret }, null);
  await sql('insert into connections(project_id,service,settings,secret) values ($1,$2,$3,$4) on conflict (project_id) do update set service=$2, settings=$3, secret=$4, error=null, ok_at=now()', [p, service, JSON.stringify(settings), await seal(secret, p)]); return found;
}
export const disconnect = (p: string) => sql('delete from connections where project_id=$1', [p]);
export async function topPages(p: string): Promise<PageRow[]> { const c = await find(p); return c ? (await rows(await open(c, p), null)).slice(0, 20) : []; }

/** Цифры для страниц анализа. Сбой аналитики анализ не останавливает: он попадёт в примечание. */
export async function trafficFor(p: string, urls: string[], device: Device): Promise<Traffic | null> {
  const c = await find(p); if (!c) return null;
  const at = urls.map(u => { try { return u ? new URL(u) : null; } catch { return null; } }), real = at.filter(u => u !== null), blank = urls.map(() => null); if (!real.length) return null;
  try {
    const want = { hosts: uniq(real.flatMap(u => [site(u.hostname), `www.${site(u.hostname)}`])), paths: uniq(real.flatMap(u => { const raw = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') || '/' : '/'; return [raw, page(raw)].flatMap(x => x === '/' ? [x] : [x, `${x}/`]); })) };
    const found = await rows(await open(c, p), want, device); await sql('update connections set error=null, ok_at=now() where project_id=$1', [p]);
    return { service: c.service, pages: at.map(u => { const own = u && found.find(r => (c.service === 'plausible' ? site(u.hostname) === r.site || site(u.hostname).endsWith(`.${r.site}`) : r.site === site(u.hostname)) && r.page === page(u.pathname)); return own ? { visitors: own.visitors, phone: own.phone, desktop: own.desktop, depth: own.depth, seconds: own.seconds } : null; }) };
  } catch (e) {
    const error = e instanceof UserError ? e.message : 'We could not read the analytics'; if (!(e instanceof UserError)) console.error(e);
    await sql('update connections set error=$2 where project_id=$1', [p, error]); return { service: c.service, pages: blank, error };
  }
}
