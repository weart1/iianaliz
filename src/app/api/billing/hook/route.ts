import { origin } from '@/server/accounts';
import { hook } from '@/server/billing';

/** Сюда обращается Stripe. Сбой отвечает ошибкой 500, и Stripe пришлёт уведомление ещё раз. */
export async function POST(req: Request) {
  const answer = (status: number) => Response.json({ ok: status === 200 }, { status });
  if (Number(req.headers.get('content-length')) > 1_000_000) return answer(413);
  try { return answer(await hook(await req.text(), req.headers.get('stripe-signature'), origin(req))); } catch (e) { console.error('Stripe, уведомление:', e instanceof Error ? e.message : e); return answer(500); }
}
