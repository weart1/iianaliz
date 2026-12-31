import { generateKeyPairSync, createVerify } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { fill, trafficLines } from '../src/engine/traffic';

type Hit = { url: string; auth: string; body: Record<string, never> & { query?: { query: string } } & string };
let dir = '', a: typeof import('../src/server/analytics'), sql: typeof import('../src/server/db').sql, answer: (h: Hit) => unknown = () => ({}), hits: Hit[] = [];
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), json = JSON.stringify({ client_email: 'r@x.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://evil.example/' });
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-an-')); delete process.env.DATABASE_URL; Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1' });
  vi.stubGlobal('fetch', async (url: string, o: { headers: Record<string, string>; body: string | URLSearchParams }) => { const h = { url, auth: o.headers.authorization, body: typeof o.body === 'string' ? JSON.parse(o.body) : o.body.toString() }; hits.push(h); const r = answer(h); return r instanceof Response ? r : Response.json(r); });
  ({ sql } = await import('../src/server/db')); a = await import('../src/server/analytics'); await (await import('../src/server/runs')).getProfile();
});
afterAll(async () => { vi.unstubAllGlobals(); await rm(dir, { recursive: true, force: true }); });

describe('аналитика', () => {
  it('PostHog: складывает варианты адреса, берёт прокрутку и прячет ключ', async () => {
    answer = h => ({ results: h.body.query!.query.includes('prev_pageview') ? [['firm.example', '/buy', .4, 25, 100]] : [['www.firm.example', '/buy/', 40, 30, 10], ['firm.example', '/buy', 60, 40, 20]] });
    await a.connect('main', 'posthog', { region: 'eu', project: '7' }, 'phx_secret_key'); expect(hits[0]).toMatchObject({ url: 'https://eu.posthog.com/api/projects/7/query/', auth: 'Bearer phx_secret_key' });
    const [row] = await sql<{ secret: string }>('select secret from connections'); expect(row.secret).not.toContain('phx'); expect(JSON.stringify(await a.connection('main'))).not.toContain('phx');
    const t = await a.trafficFor('main', ["https://firm.example/buy?x=1", '', "https://firm.example/it's"], 'phone'); expect(t).toEqual({ service: 'posthog', pages: [{ visitors: 100, phone: 70, desktop: 30, depth: .4, seconds: 25 }, null, null] });
    const sent = hits.at(-1)!.body.query!.query; expect(sent).toContain("'/it\\'s'"); expect(sent).toContain("= 'Mobile'");
  });
  it('сбой аналитики не ломает анализ и виден на странице', async () => { answer = () => new Response('no', { status: 401 }); expect((await a.trafficFor('main', ['https://firm.example/'], 'phone'))!.error).toContain('проверьте ключ'); expect((await a.connection('main'))!.error).toContain('PostHog не пустил'); });
  it('нерабочее подключение не сохраняется и не затирает прежнее', async () => { await expect(a.connect('main', 'plausible', { site: 'x.example' }, 'ключ-ключ-ключ')).rejects.toThrow('Plausible'); expect((await a.connection('main'))!.service).toBe('posthog'); });
  it('Google: подписывает запрос и не слушает адрес из файла', async () => {
    hits = []; answer = h => h.url.includes('oauth2') ? { access_token: 'T' } : { rows: (h.body as unknown as { dimensions: object[] }).dimensions.length === 3 ? [{ dimensionValues: [{ value: 'firm.example' }, { value: '/' }, { value: 'mobile' }], metricValues: [{ value: '80' }] }] : [{ dimensionValues: [{ value: 'firm.example' }, { value: '/' }], metricValues: [{ value: '100' }, { value: '2500' }] }] };
    await a.connect('main', 'ga4', { property: '9' }, json); expect(hits.map(h => new URL(h.url).hostname)).toEqual(['oauth2.googleapis.com', 'analyticsdata.googleapis.com', 'analyticsdata.googleapis.com']);
    const jwt = new URLSearchParams(hits[0].body).get('assertion')!.split('.'); expect(createVerify('RSA-SHA256').update(`${jwt[0]}.${jwt[1]}`).verify(publicKey, jwt[2], 'base64url')).toBe(true);
    expect((await a.trafficFor('main', ['https://www.firm.example'], 'phone'))!.pages[0]).toEqual({ visitors: 100, phone: 80, desktop: 0, depth: null, seconds: 25 }); await expect(a.connect('main', 'ga4', { property: '9' }, '{"a":1}')).rejects.toThrow('сервисного аккаунта');
  });
  it('Plausible: чужому сайту цифры не достаются', async () => {
    answer = h => ({ results: (h.body as unknown as { dimensions: string[] }).dimensions.length === 2 ? [{ dimensions: ['/', 'Laptop'], metrics: [30] }, { dimensions: ['/', 'Mobile'], metrics: [70] }] : [{ dimensions: ['/'], metrics: [100, 55, 12] }] });
    await a.connect('main', 'plausible', { site: 'firm.example' }, 'plausible-key'); expect((await a.trafficFor('main', ['https://firm.example/', 'https://other.example/'], 'phone'))!.pages).toEqual([{ visitors: 100, phone: 70, desktop: 30, depth: .55, seconds: 12 }, null]);
  });
  it('числа воронки не смешиваются, выводы только при достаточных данных', () => {
    const p = { visitors: 100, phone: 80, desktop: 20, depth: .4, seconds: 5 }, t = { service: 'posthog' as const, pages: [p, null] };
    expect(fill([{ visits: null }, { visits: null }], t)).toEqual([{ visits: 100 }, { visits: null }]); expect(fill([{ visits: 5 }, { visits: null }], t)[1].visits).toBeNull();
    expect(trafficLines(p, 'desktop', 2).join(' ')).toMatch(/80% посетителей заходят с телефона.*до 40%.*места: 2/); expect(trafficLines({ ...p, visitors: 9 }, 'desktop', 2)).toHaveLength(1);
  });
});
