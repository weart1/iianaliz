import { randomBytes } from 'node:crypto';
import { cookie, origin } from './accounts';

// Конверсии ChatGPT Ads с сервера: https://developers.openai.com/ads/conversions-api
const PIXEL = 'XYvodv8gj5ESqwRQZ3cX82', URL_TO = `https://bzr.openai.com/v1/events?pid=${PIXEL}`, WAIT = [0, 2_000, 15_000];
/** Номер регистрации. Его же отправляет пиксель, поэтому OpenAI засчитает её один раз. */
export const signupId = () => `signup_${randomBytes(12).toString('hex')}`;
/** Метки пикселя берём как есть, но только похожие на настоящие. */
const mark = (req: Request, name: string) => { const raw = cookie(req, name); if (!raw) return undefined; let v = raw; try { v = decodeURIComponent(raw); } catch {} return v.length <= 1000 && /^[\x21-\x7e]+$/.test(v) ? v : undefined; };

/** Сообщает о регистрации. Только если человек не отказался от измерения рекламы, и без почты, имени и IP. */
export function signupEvent(req: Request, id: string, at = Date.now()) {
  if (cookie(req, 'upvertly_ads') !== '1') return null;
  const oppref = mark(req, '__oppref'), obref = mark(req, '__obref');
  return { id, type: 'registration_completed', timestamp_ms: at, ...(oppref ? { oppref } : {}), source_url: `${origin(req)}/signup`, action_source: 'web', ...(obref ? { user: { obref } } : {}), data: { type: 'customer_action' } };
}
/** Отправка идёт в стороне: вход не ждёт OpenAI и не ломается, если он не ответил. */
export async function reportSignup(req: Request, id: string, wait = WAIT): Promise<boolean> {
  const key = process.env.OPENAI_ADS_KEY, e = key ? signupEvent(req, id) : null; if (!e) return false; let why = '';
  for (const ms of wait) {
    if (ms) await new Promise(ok => setTimeout(ok, ms));
    const r = await fetch(URL_TO, { method: 'POST', signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ validate_only: false, events: [e] }) }).catch(() => null);
    if (r?.ok) return true; why = r ? `${r.status} ${(await r.text().catch(() => '')).slice(0, 300)}` : 'нет ответа';
    // Неверный ключ или поле повтор не исправит.
    if (r && r.status < 500 && r.status !== 429) break;
  }
  console.error('Конверсия ChatGPT Ads не отправлена:', why); return false;
}
