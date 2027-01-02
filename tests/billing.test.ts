import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Stripe from 'stripe';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

// Вместо Stripe отвечает маленькая подделка: помнит клиентов, подписки и всё, что у неё попросили.
type Sub = { id: string; customer: string; status: string; cancel_at: number | null; cancel_at_period_end: boolean; items: { data: { id: string; current_period_end: number; price: { product: string; unit_amount?: number } }[] } };
const ads: Record<string, unknown>[] = [];
let dir = '', bill: typeof import('../src/server/billing'), sql: typeof import('../src/server/db').sql, acc: typeof import('../src/server/accounts'), me = 0, token = '', down = false, decline = false, bought = '', own: Record<string, number> | null = null;
const calls: string[] = [], subs: Sub[] = [], prices: Record<string, string>[] = [], open: string[] = [], END = 1_900_000_000, SITE = 'https://app.example', WH = 'whsec_test';
const add = (id: string, plan: string, over: Partial<Sub> = {}) => subs.push({ id, customer: 'cus_1', status: 'active', cancel_at: null, cancel_at_period_end: false, items: { data: [{ id: `si_${id}`, current_period_end: END, price: { product: plan } }] }, ...over });
const fake = async (u: string | URL, o: RequestInit = {}) => {
  if (String(u).includes('bzr.openai.com')) { const d = JSON.parse(String(o.body)); ads.push({ ...d.events[0], test: d.validate_only }); return Response.json({}); }
  const url = new URL(u), m = o.method ?? 'GET', at = url.pathname.slice(4), b = Object.fromEntries(new URLSearchParams(String(o.body ?? ''))); calls.push(`${m} ${at}`); const ok = (d: unknown, status = 200) => Response.json(d, { status }), no = (code: string, type = 'invalid_request_error', status = 400) => ok({ error: { type, code, message: code } }, status);
  if (down) return no('api_error', 'api_error', 400); if (at === 'customers' && m === 'POST') return ok({ id: 'cus_1' }); if (at === 'customers/cus_1') { if (m === 'DELETE') { subs.length = 0; return ok({ id: 'cus_1', deleted: true }); } return ok({ id: 'cus_1' }); }
  if (at === 'webhook_endpoints') return ok({ id: 'we_1', secret: WH }); if (at === 'products') return ok({ id: b.id }); if (at === 'prices') { if (m === 'GET') return ok({ data: prices.filter(p => p.lookup_key === url.searchParams.get('lookup_keys[0]')) }); const p = { ...b, id: `price_${b.product}` }; prices.push(p); return ok(p); }
  if (at.startsWith('prices/')) { const n = own?.[at.slice(7)]; return n ? ok({ id: at.slice(7), active: true, currency: 'usd', unit_amount: n, recurring: { interval: 'month', interval_count: 1 } }) : no('resource_missing', 'invalid_request_error', 404); }
  if (at === 'subscriptions') return ok({ data: subs }); if (at.startsWith('subscriptions/')) { if (decline) return no('card_declined', 'card_error', 402); const s = subs.find(x => at.endsWith(x.id))!; s.items.data[0].price.product = b['items[0][price]'].slice(6); return ok(s); }
  if (at === 'checkout/sessions') { if (m === 'GET') return ok({ data: open.map(id => ({ id })) }); open.push('cs_1'); bought = b['line_items[0][price]']; return ok({ id: 'cs_1', url: 'https://checkout.stripe.com/c/1' }); } if (at.endsWith('/expire')) { open.length = 0; return ok({}); }
  if (at === 'billing_portal/configurations') return ok(m === 'GET' ? { data: [] } : { id: 'bpc_1' }); if (at === 'billing_portal/sessions') return ok({ url: 'https://billing.stripe.com/p/1' }); throw new Error(`Неизвестный запрос ${m} ${at}`);
};
const plan = async () => (await sql<{ plan: string }>('select plan from accounts where id=$1', [me]))[0]?.plan;
const ping = async (secret = WH) => { const body = JSON.stringify({ id: 'evt_1', object: 'event', type: 'customer.subscription.updated', data: { object: { id: 'sub_1', customer: 'cus_1' } } }); return bill.hook(body, await new Stripe('sk_test_x').webhooks.generateTestHeaderStringAsync({ payload: body, secret }), SITE); };

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-pay-')); delete process.env.DATABASE_URL; Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1', APP_HOST: 'app.example', STRIPE_SECRET_KEY: 'sk_test_x' }); (globalThis as { __worker?: boolean }).__worker = true; vi.stubGlobal('fetch', fake);
  ({ sql } = await import('../src/server/db')); bill = await import('../src/server/billing'); acc = await import('../src/server/accounts'); ({ token } = await acc.enter({ email: 'ann@firm.example' })); me = (await sql<{ id: number }>('select id from accounts'))[0].id;
});
afterAll(async () => { vi.unstubAllGlobals(); delete process.env.APP_HOST; delete process.env.STRIPE_SECRET_KEY; await rm(dir, { recursive: true, force: true }); });

it('покупка ведёт на Stripe, тариф включается только после оплаты', async () => {
  expect(await bill.billing(null)).toMatchObject({ on: false, sub: null }); expect(await bill.billing(me)).toMatchObject({ on: true, sub: null, prices: { pro: 49.99 } }); await expect(bill.buy(null, 'pro', SITE)).rejects.toThrow('not open');
  expect((await bill.buy(me, 'pro', SITE)).url).toContain('checkout.stripe.com'); expect(prices[0]).toMatchObject({ unit_amount: '4999', currency: 'usd', 'recurring[interval]': 'month' }); expect(await plan()).toBe('free');
  await bill.buy(me, 'pro', SITE); expect(calls).toContain('POST checkout/sessions/cs_1/expire'); expect(calls.filter(c => c === 'POST webhook_endpoints')).toHaveLength(1); expect(prices).toHaveLength(1);
});
it('цены и суммы берём из Stripe, даже если порядок перепутан', async () => {
  own = { price_1UtUDo3PkvihUffz8YpDHF40: 24999, price_1UtUEe3PkvihUffzEVLsZola: 4999, price_1UtUFC3PkvihUffzPzfTdJJw: 1999 }; const n = prices.length;
  await bill.buy(me, 'starter', SITE); expect(bought).toBe('price_1UtUFC3PkvihUffzPzfTdJJw'); await bill.buy(me, 'elite', SITE); expect(bought).toBe('price_1UtUDo3PkvihUffz8YpDHF40'); expect(prices).toHaveLength(n);
  process.env.STRIPE_SECRET_KEY = 'sk_test_y'; expect(await bill.prices()).toEqual({ on: true, starter: 19.99, pro: 49.99, elite: 249.99 }); process.env.STRIPE_SECRET_KEY = 'sk_test_x';
  add('sub_0', 'prod_VvKvyz8mppXnTZ'); await ping(); expect(await plan()).toBe('starter'); subs.length = 0; own = null; await ping(); expect(await plan()).toBe('free');
});
it('об оплате сообщаем рекламе один раз и только с согласия', async () => {
  process.env.OPENAI_ADS_KEY = 'k'; const pay = (id: string) => { add(id, 'upvertly_pro'); Object.assign(subs[0].items.data[0].price, { unit_amount: 4900, currency: 'usd' }); }, end = async () => { subs.length = 0; await ping(); };
  await bill.buy(me, 'pro', SITE, { oppref: 'abc', obref: 'br' }); await ping(); expect(ads).toEqual([]); pay('sub_a'); await ping(); await ping(); await bill.billing(me);
  expect(ads).toEqual([{ id: 'sub_a', type: 'subscription_created', timestamp_ms: expect.any(Number), oppref: 'abc', source_url: 'https://app.example/plan', action_source: 'web', user: { obref: 'br' }, data: { type: 'plan_enrollment', plan_id: 'pro', amount: 4900, currency: 'USD' }, test: true }]);
  await bill.buy(me, 'elite', SITE, { oppref: 'abc' }); expect(ads).toHaveLength(1); await end(); await bill.buy(me, 'pro', SITE, null); pay('sub_b'); await ping(); expect(ads).toHaveLength(1); await end();
  process.env.STRIPE_SECRET_KEY = 'sk_live_x'; await bill.buy(me, 'pro', SITE, {}); pay('sub_c'); await bill.billing(me); expect(ads[1]).toMatchObject({ id: 'sub_c', test: false }); subs.length = 0; await bill.billing(me); process.env.STRIPE_SECRET_KEY = 'sk_test_x'; delete process.env.OPENAI_ADS_KEY;
});
it('уведомление без верной подписи ничего не меняет', async () => { add('sub_1', 'upvertly_pro'); expect(await ping('whsec_чужой')).toBe(400); expect(await bill.hook('{}', null, SITE)).toBe(400); expect(await plan()).toBe('free'); expect(await ping()).toBe(200); expect(await plan()).toBe('pro'); });
it('тариф меняется без второй подписки, отказ карты его не меняет', async () => {
  const n = calls.filter(c => c === 'POST checkout/sessions').length; decline = true; await expect(bill.buy(me, 'elite', SITE)).rejects.toThrow('declined'); expect(await plan()).toBe('pro'); decline = false;
  expect(await bill.buy(me, 'elite', SITE)).toEqual({ url: null }); expect(await plan()).toBe('elite'); expect(calls.filter(c => c === 'POST checkout/sessions')).toHaveLength(n);
});
it('подарок владельца переживает продление, чужие подписки не считаются', async () => {
  await sql("update accounts set plan='pro' where id=$1", [me]); await ping(); expect(await plan()).toBe('pro'); add('sub_2', 'другой_товар'); await ping(); expect((await bill.billing(me)).sub?.plan).toBe('elite');
});
it('долг и отмена видны клиенту, после конца подписки тариф Free', async () => {
  subs[0].status = 'past_due'; expect((await bill.billing(me)).sub).toMatchObject({ late: true }); await expect(bill.buy(me, 'pro', SITE)).rejects.toThrow('last payment'); subs[0].status = 'active'; subs[0].cancel_at = END;
  expect((await bill.billing(me)).sub).toEqual({ plan: 'elite', until: new Date(END * 1000).toISOString(), ends: true, late: false }); await expect(bill.buy(me, 'pro', SITE)).rejects.toThrow('set to end'); expect((await bill.portal(me, SITE)).url).toContain('billing.stripe.com');
  subs[0].status = 'canceled'; await ping(); expect(await plan()).toBe('free'); await sql("update accounts set plan='elite' where id=$1", [me]); await ping(); expect(await plan()).toBe('elite');
});
it('кабинет не удаляется, пока списания не остановлены', async () => {
  subs[0].status = 'active'; await ping(); const req = new Request(SITE, { headers: { cookie: `${acc.SESSION}=${token}` } }); down = true; await expect(acc.removeAccount(req)).rejects.toThrow('not deleted'); expect(await plan()).toBeTruthy();
  down = false; await acc.removeAccount(req); expect(calls).toContain('DELETE customers/cus_1'); expect(await plan()).toBeUndefined();
});
