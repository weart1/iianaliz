import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { PLANS, type PlanId } from '../engine/plans';
import { UserError } from '../engine/safety';
import { reportPaid, type Marks } from './ads';
import { seal, unseal } from './analytics';
import { sql, tx } from './db';
import { note } from './journal';

export type PaidPlan = Exclude<PlanId, 'free'>;
/** on: оплата включена. sub: за что клиент платит сейчас. ends: подписка отменена и закончится в until. late: последний платёж не прошёл. */
export type Billing = { on: boolean; sub: { plan: PaidPlan; until: string | null; ends: boolean; late: boolean } | null; prices: Prices };
type Row = { id: number; email: string; stripe_customer: string | null; stripe_sub: string | null; paid_plan: PaidPlan | null; paid_status: string | null; paid_until: Date | null; paid_ends: boolean; ad_marks: Marks | null };

export const billingOn = () => !!(process.env.STRIPE_SECRET_KEY && process.env.APP_HOST);
const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!, { httpClient: Stripe.createFetchHttpClient(), timeout: 20_000, maxNetworkRetries: 2 });
const rowOf = async (id: number) => (await sql<Row>('select * from accounts where id=$1', [id]))[0];
const gone = (e: unknown) => e instanceof Stripe.errors.StripeError && e.code === 'resource_missing';
/** Ошибку Stripe пишем в журнал сервера, клиенту отдаём понятный текст. */
async function tried<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (!(e instanceof Stripe.errors.StripeError)) throw e; console.error('Stripe:', e.type, e.code ?? '', e.message);
    throw new UserError(e instanceof Stripe.errors.StripeCardError ? 'Your card was declined. Open “Manage billing” to change the card, then try again. Your plan has not changed' : 'The payment service did not respond. Nothing was charged. Please try again in a minute');
  }
}

// ---------- Настройка Stripe: товары, цены, страница управления и уведомления создаются сами ----------
const product = (p: PaidPlan) => `upvertly_${p}`;
const planOfProduct = (id: string) => (['starter', 'pro', 'elite'] as const).find(p => product(p) === id);
/** Цены, которые владелец завёл в Stripe сам. Суммы берём оттуда: самая низкая это Starter, самая высокая Elite. */
const OWN: Record<PaidPlan, { product: string; price: string }> = {
  starter: { product: 'prod_VvKtc04Ef8Jm5p', price: 'price_1UtUDo3PkvihUffz8YpDHF40' }, pro: { product: 'prod_VvKuAyq1RhfnWr', price: 'price_1UtUEe3PkvihUffzEVLsZola' }, elite: { product: 'prod_VvKvyz8mppXnTZ', price: 'price_1UtUFC3PkvihUffzPzfTdJJw' }
};
const PAID = Object.keys(OWN) as PaidPlan[];
const usable = (x: Stripe.Price | null) => !!x?.active && x.currency === 'usd' && !!x.unit_amount && x.recurring?.interval === 'month' && x.recurring.interval_count === 1;
/** Какому тарифу принадлежит каждая цена владельца. Если какой-то цены нет, верим порядку в OWN. */
async function ownPrices(s: Stripe) {
  const all = await Promise.all(PAID.map(async x => ({ product: OWN[x].product, price: await s.prices.retrieve(OWN[x].price).catch(e => { if (gone(e)) return null; throw e; }) })));
  if (all.every(x => x.price?.unit_amount)) all.sort((a, b) => a.price!.unit_amount! - b.price!.unit_amount!);
  return PAID.map((plan, i) => { const { product, price } = all[i]; if (price && !usable(price)) console.error(`Stripe: цена ${price.id} не подходит тарифу ${PLANS[plan].name}: нужна активная, в долларах, раз в месяц`); return { plan, product, price: usable(price) ? price : null }; });
}
export type Prices = { on: boolean } & Record<PaidPlan, number>;
const SPARE: Record<PaidPlan, number> = { starter: PLANS.starter.price, pro: PLANS.pro.price, elite: PLANS.elite.price };
let seen: { key: string; until: number; value: Promise<Prices> } | null = null, good: Prices | null = null;
/** Цены для сайта и кабинета прямо из Stripe. Помним пять минут, а при сбое показываем последние известные. */
export function prices(): Promise<Prices> {
  if (!billingOn()) return Promise.resolve({ on: false, ...SPARE }); const key = process.env.STRIPE_SECRET_KEY!; if (seen?.key === key && seen.until > Date.now()) return seen.value;
  const value = ownPrices(stripe()).then(all => good = { on: true, ...SPARE, ...Object.fromEntries(all.flatMap(x => x.price ? [[x.plan, x.price.unit_amount! / 100]] : [])) }).catch(e => { console.error('Stripe, цены:', e instanceof Error ? e.message : e); if (seen) seen.until = Date.now() + 30_000; return good ?? { on: true, ...SPARE }; });
  seen = { key, until: Date.now() + 300_000, value }; return value;
}
/** С тестовым ключом цен владельца может не быть, тогда создаём свои. */
async function priceOf(s: Stripe, p: PaidPlan) {
  const own = (await ownPrices(s)).find(x => x.plan === p)?.price; if (own) return own.id;
  const plan = PLANS[p], key = `upvertly_${p}_${plan.price}_usd_month`, found = (await s.prices.list({ lookup_keys: [key], active: true, limit: 1 })).data[0]; if (found) return found.id;
  await s.products.create({ id: product(p), name: `Upvertly ${plan.name}` }).catch(e => { if (!(e instanceof Stripe.errors.StripeError && e.code === 'resource_already_exists')) throw e; });
  return (await s.prices.create({ product: product(p), currency: 'usd', unit_amount: Math.round(plan.price * 100), recurring: { interval: 'month' }, lookup_key: key }, { idempotencyKey: key })).id;
}
const EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'];
const hookId = (site: string) => createHash('sha256').update(`${process.env.STRIPE_SECRET_KEY} ${site}`).digest('hex').slice(0, 32);
/** Секрет уведомлений Stripe показывает один раз, поэтому сразу шифруем и сохраняем. */
async function ensureHook(s: Stripe, site: string) {
  const id = hookId(site); if ((await sql('select 1 from stripe_hooks where id=$1', [id])).length) return;
  // Ждать чужой сервис внутри транзакции нельзя: встроенная база встала бы целиком. От повтора защищает ключ запроса.
  const h = await s.webhookEndpoints.create({ url: `${site}/api/billing/hook`, enabled_events: EVENTS, description: 'Upvertly' }, { idempotencyKey: `hook-${id}` });
  await sql('insert into stripe_hooks(id,secret) values ($1,$2) on conflict do nothing', [id, await seal(h.secret!, id)]);
}
async function portalConfig(s: Stripe) {
  const mine = (await s.billingPortal.configurations.list({ active: true, limit: 50 })).data.find(c => c.metadata?.app === 'upvertly'); if (mine) return mine.id;
  return (await s.billingPortal.configurations.create({ metadata: { app: 'upvertly' }, features: { invoice_history: { enabled: true }, payment_method_update: { enabled: true }, subscription_cancel: { enabled: true, mode: 'at_period_end' } } })).id;
}

// ---------- Подписка ----------
const LIVE = new Set(['active', 'trialing', 'past_due']), DEAD = new Set(['canceled', 'incomplete_expired']);
const productOf = (x: Stripe.Subscription) => { const p = x.items.data[0]?.price.product; return typeof p === 'string' ? p : p?.id ?? ''; };
/** Тариф подписки узнаём по товару. Цены владельца спрашиваем, только если среди подписок есть его товар. */
async function planner(s: Stripe, list: Stripe.Subscription[]) {
  const own = list.some(x => PAID.some(p => OWN[p].product === productOf(x))) ? await ownPrices(s) : [];
  return (x: Stripe.Subscription) => own.find(o => o.product === productOf(x))?.plan ?? planOfProduct(productOf(x));
}
/** Состояние всегда берём из самого Stripe, поэтому порядок и повторы уведомлений ни на что не влияют. */
export async function sync(customer: string) {
  const s = stripe(), list = (await s.subscriptions.list({ customer, status: 'all', limit: 100 })).data, mine = await planner(s, list), all = list.flatMap(x => { const plan = mine(x); return plan && LIVE.has(x.status) ? [{ x, plan }] : []; }).sort((a, b) => PLANS[b.plan].price - PLANS[a.plan].price), best = all[0];
  const paid = await tx(async q => {
    const [a] = await q<Row>('select * from accounts where stripe_customer=$1 for update', [customer]); if (!a) return;
    if (!best) { if (!a.stripe_sub) return; await q("update accounts set plan='free', stripe_sub=null, paid_plan=null, paid_status=null, paid_until=null, paid_ends=false where id=$1", [a.id]); await q('insert into journal(who,role,action,detail) values ($1,$2,$3,$4)', ['Stripe', 'Оплата', 'Подписка закончилась', `№${a.id}: ${a.paid_plan ? PLANS[a.paid_plan].name : ''}`]); return; }
    const { x, plan } = best, end = x.items.data[0].current_period_end;
    await q(`update accounts set stripe_sub=$2, paid_plan=$3, paid_status=$4, paid_until=to_timestamp($5), paid_ends=$6${a.paid_plan === plan && a.stripe_sub ? '' : ', plan=$3'} where id=$1`, [a.id, x.id, plan, x.status, x.cancel_at ?? end, x.cancel_at_period_end || x.cancel_at !== null]);
    if (a.paid_plan !== plan) await q('insert into journal(who,role,action,detail) values ($1,$2,$3,$4)', ['Stripe', 'Оплата', 'Оплачен тариф', `№${a.id}: ${PLANS[plan].name}`]);
    // Новая подписка, а не смена тарифа или продление. Метки стираются здесь же, поэтому событие уходит один раз.
    if (a.stripe_sub || !a.ad_marks || x.status !== 'active') return; await q('update accounts set ad_marks=null where id=$1', [a.id]);
    const pr = x.items.data[0].price; return { marks: a.ad_marks, sub: x.id, plan, amount: pr.unit_amount, currency: pr.currency };
  });
  if (paid) void reportPaid(paid.marks, paid);
}
/** Открыл страницу тарифа: сверяемся со Stripe, даже если уведомление потерялось. */
export async function billing(account: number | null): Promise<Billing> {
  if (account === null || !billingOn()) return { on: false, sub: null, prices: { on: false, ...SPARE } }; let a = await rowOf(account);
  if (a.stripe_customer) { await sync(a.stripe_customer).catch(e => console.error('Stripe, сверка:', e instanceof Error ? e.message : e)); a = await rowOf(account); }
  return { on: true, sub: a.stripe_sub && a.paid_plan ? { plan: a.paid_plan, until: a.paid_until?.toISOString() ?? null, ends: a.paid_ends, late: a.paid_status === 'past_due' } : null, prices: await prices() };
}
async function customerOf(s: Stripe, a: Row) {
  if (a.stripe_customer) { const c = await s.customers.retrieve(a.stripe_customer).catch(e => { if (gone(e)) return null; throw e; }); if (c && !c.deleted) return c.id; }
  const c = await s.customers.create({ email: a.email, metadata: { account: String(a.id) } }, { idempotencyKey: `customer-${a.id}-${a.stripe_customer ?? 'new'}` });
  await sql('update accounts set stripe_customer=$2 where id=$1', [a.id, c.id]); return c.id;
}
/** Первая покупка ведёт на страницу Stripe. Если подписка уже есть, тариф меняется на месте с пересчётом за остаток месяца. */
export async function buy(account: number | null, plan: PaidPlan, site: string, marks: Marks | null = null): Promise<{ url: string | null }> {
  if (account === null || !billingOn()) throw new UserError('Payments are not open yet'); const s = stripe();
  return tried(async () => {
    const a = await rowOf(account), customer = await customerOf(s, a); await ensureHook(s, site);
    const list = (await s.subscriptions.list({ customer, status: 'all', limit: 100 })).data, mine = await planner(s, list), all = list.filter(x => mine(x) && !DEAD.has(x.status)), sub = all.find(x => LIVE.has(x.status)), price = await priceOf(s, plan);
    if (sub) {
      if (sub.cancel_at !== null || sub.cancel_at_period_end) throw new UserError('Your subscription is set to end. Renew it in “Manage billing” first, then change the plan');
      if (sub.status === 'past_due') throw new UserError('Your last payment did not go through. Update the card in “Manage billing” first');
      if (mine(sub) !== plan) await s.subscriptions.update(sub.id, { items: [{ id: sub.items.data[0].id, price }], proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete' });
      await sync(customer); return { url: null };
    }
    await sql('update accounts set ad_marks=$2 where id=$1', [a.id, marks && JSON.stringify(marks)]);
    // Вторая вкладка с оплатой не должна списать деньги ещё раз.
    for (const x of (await s.checkout.sessions.list({ customer, status: 'open', limit: 20 })).data) await s.checkout.sessions.expire(x.id);
    const c = await s.checkout.sessions.create({ mode: 'subscription', customer, line_items: [{ price, quantity: 1 }], success_url: `${site}/plan?paid=1`, cancel_url: `${site}/plan`, metadata: { account: String(a.id) } }); return { url: c.url };
  });
}
export async function portal(account: number | null, site: string): Promise<{ url: string | null }> {
  const a = account === null || !billingOn() ? null : await rowOf(account); if (!a?.stripe_customer) throw new UserError('You have no payments yet'); const s = stripe();
  return tried(async () => ({ url: (await s.billingPortal.sessions.create({ customer: a.stripe_customer!, configuration: await portalConfig(s), return_url: `${site}/plan` })).url }));
}
/** Уведомление от Stripe. Подпись обязательна, из самого уведомления берём только номер клиента. */
export async function hook(body: string, sign: string | null, site: string): Promise<number> {
  const id = hookId(site), [h] = billingOn() ? await sql<{ secret: string }>('select secret from stripe_hooks where id=$1', [id]) : []; if (!h || !sign) return 400;
  let e: Stripe.Event; try { e = await stripe().webhooks.constructEventAsync(body, sign, await unseal(h.secret, id)); } catch { return 400; }
  const c = (e.data.object as { customer?: string | { id: string } | null }).customer, customer = typeof c === 'string' ? c : c?.id; if (customer) await sync(customer); return 200;
}
/** Удаление кабинета сначала прекращает списания. Если Stripe не ответил, кабинет остаётся. */
export async function stopPaying(account: number) {
  const a = await rowOf(account); if (!a?.stripe_customer) return;
  const fail = () => new UserError('We could not stop your subscription, so your account was not deleted. Please try again in a minute');
  if (!process.env.STRIPE_SECRET_KEY) { if (a.stripe_sub) throw fail(); return; }
  try { await stripe().customers.del(a.stripe_customer); } catch (e) { if (gone(e)) return; console.error('Stripe, удаление:', e instanceof Error ? e.message : e); throw fail(); }
  await note(null, 'Подписка остановлена', `№${a.id}`);
}
