import { PostHog } from 'posthog-node';
import { sql } from './db';

const g = globalThis as { __posthog?: PostHog | null };

/** Один клиент PostHog на процесс. Без ключа аналитика молча выключена, а приложение работает как раньше. */
function client(): PostHog | null {
  if (g.__posthog !== undefined) return g.__posthog;
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim(), host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
  if (!token) {
    if (process.env.NODE_ENV !== 'production') console.warn('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured');
    return g.__posthog = null;
  }
  const ph = g.__posthog = new PostHog(token, { ...(host ? { host } : {}), enableExceptionAutocapture: true });
  // Очередь отправляется в фоне, при остановке процесса ждём её ограниченное время.
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => { void ph.shutdown(3000).catch(() => {}); });
  return ph;
}

export { client as posthogClient };

/**
 * Событие от имени кабинета клиента: distinctId это accounts.id, тот же, что в браузере.
 * Владелец платформы и локальная установка не имеют кабинета, их действия не считаем.
 * Сбой аналитики никогда не ломает работу.
 */
export async function track(account: number | string | null, event: string, properties: Record<string, unknown> = {}): Promise<void> {
  const ph = account === null ? null : client(); if (!ph || account === null) return;
  try { ph.capture({ distinctId: String(account), event, properties }); } catch { /* аналитика не должна ломать запрос */ }
}

/** То же для продукта: кабинет находим по номеру продукта. */
export async function trackIn(project: string, event: string, properties: Record<string, unknown> = {}): Promise<void> {
  try { const [r] = await sql<{ account_id: number | null }>('select account_id from projects where id=$1', [project]); await track(r?.account_id ?? null, event, properties); } catch { /* аналитика не должна ломать запрос */ }
}
