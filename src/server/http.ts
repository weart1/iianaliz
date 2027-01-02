import { z } from 'zod';
import { NeedPlan, UserError } from '../engine/safety';
import { Denied } from './auth';

export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
export const fail = (error: string, status = 400) => json({ error }, status);

/** Общая обёртка: понятный текст ошибки человеку, подробности только в журнал. */
export async function handle(fn: () => Promise<Response>) {
  try { return await fn(); }
  catch (e) {
    if (e instanceof Denied) { const r = fail(e.message, e.status); if (e.name === 'SignedOut') r.headers.set('set-cookie', 'upvertly_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'); return r; }
    if (e instanceof NeedPlan) return json({ error: e.message, upgrade: true }, 402);
    if (e instanceof UserError) return fail(e.message);
    if (e instanceof z.ZodError || e instanceof SyntaxError) return fail('Please check the fields');
    console.error(e); return fail('Something went wrong on our side. Please try again', 500);
  }
}
const str = (max: number) => z.string().trim().max(max).default('');
const money = z.number().positive().max(1e9).nullable().default(null);
export const ProfileIn = z.object({ name: str(120), product: str(200), offer: str(200), country: str(80), language: str(60), audience: str(300), price: money, period: str(40), currency: str(10), income: money, culture: str(300) });
export const Kinds = z.enum(['landing', 'quiz', 'funnel']);
export const RunIn = z.union([
  z.object({ demo: z.enum([...Kinds.options, 'creative', 'path']) }),
  z.object({ kind: Kinds, device: z.enum(['phone', 'desktop']), title: str(120), about: str(4000), steps: z.array(z.object({ title: str(80), url: str(2000), visits: z.number().int().min(0).max(1e9).nullable().default(null) })).min(1).max(8) })
]);
export const ActionIn = z.union([
  z.object({ action: z.literal('retry') }),
  z.object({ action: z.literal('decide'), finding: z.string().max(40), status: z.enum(['new', 'accepted', 'dismissed', 'done']), reason: z.string().max(200).nullable().default(null) })
]);
