import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { PLANS, type PlanId } from '../engine/plans';
import type { Profile } from '../engine/types';
import { NeedPlan, UserError } from '../engine/safety';
import { plural } from '../engine/words';
import { sql, tx, type Sql } from './db';
import { SHOTS, consent } from './training';

export type Product = { id: string; name: string; country: string; locked: boolean };
export type Cabinet = { items: Product[]; current: string; plan: { id: PlanId; used: number } | null };
type Row = { id: string; profile: Profile };
const ORDER = "order by (id='main') desc, created_at, id";
/** Без клиента это продукты владельца платформы. */
export const idsOf = async (account: number | null, q: Sql = sql) => (await q<{ id: string }>(`select id from projects where account_id is not distinct from $1 ${ORDER}`, [account])).map(r => r.id);
const planOf = async (account: number, q: Sql = sql) => PLANS[(await q<{ plan: PlanId }>('select plan from accounts where id=$1', [account]))[0].plan];
/** Страницы, потраченные в этом месяце по UTC, а на бесплатном тарифе за всё время. */
export const usedPages = async (account: number, once: boolean | undefined, q: Sql = sql) => Number((await q<{ n: number }>(`select coalesce(sum(pages),0)::int as n from starts where account_id=$1${once ? '' : " and at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'"}`, [account]))[0].n);

export async function cabinet(account: number | null, current: string): Promise<Cabinet> {
  const rows = await sql<Row>(`select id, profile from projects where account_id is not distinct from $1 ${ORDER}`, [account]), plan = account === null ? null : await planOf(account);
  return { current, items: rows.map((r, i) => ({ id: r.id, name: r.profile.name || r.profile.product || (i ? `Product ${i + 1}` : 'My product'), country: r.profile.country ?? '', locked: !!plan && i >= plan.products })), plan: plan && { id: plan.id, used: await usedPages(account!, plan.once) } };
}
export async function addProduct(account: number | null, name: string) {
  const id = randomBytes(8).toString('hex'), [first] = await idsOf(account), agreed = first ? (await consent(first))?.allowed : false;
  await tx(async q => {
    if (account !== null) { await q('select 1 from accounts where id=$1 for update', [account]); const plan = await planOf(account, q); if ((await idsOf(account, q)).length >= plan.products) throw new UserError(`The ${plan.name} plan includes ${plural(plan.products, 'product', 'products')}. A higher plan gives you more`); }
    await q('insert into projects(id,account_id,profile) values ($1,$2,$3)', [id, account, JSON.stringify({ name })]);
    // Согласие даётся на весь кабинет, поэтому новый продукт его наследует.
    if (agreed) await q('insert into consents(project_id,allowed) values ($1,true)', [id]);
  });
  return id;
}
export async function removeProduct(account: number | null, id: string) {
  if (id === 'main') throw new UserError('The main product can’t be deleted');
  const ids = await idsOf(account); if (!ids.includes(id)) throw new UserError('Product not found'); if (ids.length < 2) throw new UserError('This is your only product. To delete everything, delete your account');
  const runs = await sql<{ id: string }>('select id from runs where project_id=$1', [id]); await sql('delete from projects where id=$1', [id]);
  for (const r of runs) await rm(path.join(SHOTS, r.id), { recursive: true, force: true });
}

const MONTH = "date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'";
/** Расход клиента на Claude за срок тарифа. */
export const usedUsd = async (account: number, once: boolean | undefined, q: Sql = sql) => Number((await q<{ n: number }>(`select coalesce(sum(usd),0) as n from usage where account_id=$1${once ? '' : ` and at >= ${MONTH}`}`, [account]))[0].n);
/** Общий предел платформы из AI_BUDGET_USD: когда он исчерпан, бесплатные анализы ждут, платные работают. */
const overBudget = async (q: Sql) => { const b = Number(process.env.AI_BUDGET_USD); return b > 0 && Number((await q<{ n: number }>(`select coalesce(sum(usd),0) as n from usage where at >= ${MONTH}`))[0].n) >= b; };

/** Проверяет тариф и записывает расход. У владельца платформы пределов нет. */
export async function spend(product: string, run: string, pages: number) {
  const [p] = await sql<{ account_id: number | null }>('select account_id from projects where id=$1', [product]), account = p?.account_id ?? null; if (account === null) return;
  await tx(async q => {
    await q('select 1 from accounts where id=$1 for update', [account]); const plan = await planOf(account, q);
    if ((await idsOf(account, q)).indexOf(product) >= plan.products) throw new UserError(`This product is view-only on the ${plan.name} plan`);
    const [c] = await q<{ day: number; own: number; now: number }>("select (select count(*)::int from starts where account_id=$1 and at > now() - interval '1 day') as day, (select count(*)::int from starts where account_id=$1 and own and at > now() - interval '1 day') as own, (select count(*)::int from runs where project_id in (select id from projects where account_id=$1) and state in ('queued','running')) as now", [account]), max = Number(process.env.RUNS_PER_DAY) || Math.max(50, plan.day);
    if (c.now >= plan.queue) throw new UserError(`Wait for your current analyses to finish: the ${plan.name} plan allows ${plan.queue} in the queue at once`); if (c.day >= max) throw new UserError(`You can run ${max} analyses a day. Please try again tomorrow`);
    if (pages && c.own >= plan.day) throw new UserError(`The ${plan.name} plan includes ${plan.day} analyses a day. Please try again tomorrow`);
    if (pages && plan.id === 'free' && await overBudget(q)) throw new UserError('Free analyses are paused until the 1st: too many people are using them this month. Ready-made samples still work');
    if (pages && await usedUsd(account, plan.once, q) >= plan.usd) throw new UserError(`You have reached the Claude limit of the ${plan.name} plan.${plan.once ? '' : ' It resets on the 1st.'} Write to us if you need more`);
    const left = Math.max(0, plan.pages - await usedPages(account, plan.once, q));
    if (pages && !left && plan.id === 'free') throw new NeedPlan(`You have used your ${plan.pages} free pages. Choose a plan on the Plan page to keep going`);
    if (pages > left) throw new UserError(`This needs ${plural(pages, 'page', 'pages')}, and you have ${left} left on the ${plan.name} plan.${plan.once ? '' : ' Your limit resets on the 1st.'}`);
    await q('insert into starts(account_id,run_id,pages,own) values ($1,$2,$3,$4)', [account, run, pages, pages > 0]);
  });
}
/** Неудачный анализ страниц не тратит. */
export const refund = (run: string) => sql('update starts set pages=0 where run_id=$1 and at=(select max(at) from starts where run_id=$1)', [run]);
