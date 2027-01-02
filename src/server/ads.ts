import { randomBytes } from 'node:crypto';
import { cookie, origin } from './accounts';

// Конверсии ChatGPT Ads с сервера: https://developers.openai.com/ads/conversions-api
const PIXEL = 'XYvodv8gj5ESqwRQZ3cX82', URL_TO = `https://bzr.openai.com/v1/events?pid=${PIXEL}`, WAIT = [0, 2_000, 15_000];
/** Номер регистрации. Его же отправляет пиксель, поэтому OpenAI засчитает её один раз. */
export const signupId = () => `signup_${randomBytes(12).toString('hex')}`;
/** Метки пикселя берём как есть, но только похожие на настоящие. */
const mark = (req: Request, name: string) => { const raw = cookie(req, name); if (!raw) return undefined; let v = raw; try { v = decodeURIComponent(raw); } catch {} return v.length <= 1000 && /^[\x21-\x7e]+$/.test(v) ? v : undefined; };

export type Marks = { oppref?: string; obref?: string };
/** Метки рекламы из браузера. null: человек не соглашался на измерение, и отправлять нельзя ничего. */
export function marksOf(req: Request): Marks | null {
  if (cookie(req, 'upvertly_ads') !== '1') return null; const oppref = mark(req, '__oppref'), obref = mark(req, '__obref'); return { ...(oppref ? { oppref } : {}), ...(obref ? { obref } : {}) };
}
const event = (type: string, id: string, m: Marks, page: string, data: object) => ({ id, type, timestamp_ms: Date.now(), ...(m.oppref ? { oppref: m.oppref } : {}), source_url: page, action_source: 'web', ...(m.obref ? { user: { obref: m.obref } } : {}), data });
/** Отправка идёт в стороне: вход и оплата не ждут OpenAI и не ломаются, если он не ответил. Почту, имя и IP не передаём. */
async function send(e: ReturnType<typeof event>, wait: number[], test = false): Promise<boolean> {
  const key = process.env.OPENAI_ADS_KEY; if (!key) { console.log('ChatGPT Ads: событие не отправлено, нет OPENAI_ADS_KEY:', e.type); return false; } let why = '';
  for (const ms of wait) {
    if (ms) await new Promise(ok => setTimeout(ok, ms));
    const r = await fetch(URL_TO, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ validate_only: test, events: [e] }) }).catch(() => null);
    if (r?.ok) { console.log(test ? 'ChatGPT Ads: тестовая покупка проверена, в рекламе не засчитана' : `ChatGPT Ads: принято ${e.type}`); return true; } why = r ? `${r.status} ${(await r.text().catch(() => '')).slice(0, 300)}` : 'нет ответа';
    // Неверный ключ или поле повтор не исправит.
    if (r && r.status < 500 && r.status !== 429) break;
  }
  console.error('Конверсия ChatGPT Ads не отправлена:', e.type, why); return false;
}
export async function reportSignup(req: Request, id: string, wait = WAIT) { const m = marksOf(req); if (!m) console.log('ChatGPT Ads: регистрация без согласия на измерение, не отправляем'); return m ? send(event('registration_completed', id, m, `${origin(req)}/signup`, { type: 'customer_action' }), wait) : false; }
/** С тестовым ключом Stripe OpenAI только проверяет событие и не засчитывает его. Оплачена первая подписка. Номер берём из Stripe, поэтому повтор не засчитается второй раз. */
export async function reportPaid(m: Marks, p: { sub: string; plan: string; amount: number | null; currency: string }, wait = WAIT) {
  const site = `https://${(process.env.APP_HOST ?? '').split(',')[0].trim()}`; return send(event('subscription_created', p.sub, m, `${site}/plan`, { type: 'plan_enrollment', plan_id: p.plan, ...(p.amount ? { amount: p.amount, currency: p.currency.toUpperCase() } : {}) }), wait, /^.k_test_/.test(process.env.STRIPE_SECRET_KEY ?? ''));
}
