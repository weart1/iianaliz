import { trace } from '@opentelemetry/api';
import { sql } from './db';
import { posthogClient } from './track';

const g = globalThis as { __llmTracing?: boolean };

/** Запросы Claude из @anthropic-ai/sdk сами пишут OpenTelemetry-спаны. Этот процессор отправляет их в PostHog AI Observability. Без ключа PostHog ничего не делает. */
export async function setupLlmTracing() {
  const ph = posthogClient(); if (!ph || g.__llmTracing) return; g.__llmTracing = true;
  const [{ NodeTracerProvider }, { resourceFromAttributes }, { PostHogSpanProcessor }] = await Promise.all([import('@opentelemetry/sdk-trace-node'), import('@opentelemetry/resources'), import('@posthog/ai/otel')]);
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN!.trim(), host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
  new NodeTracerProvider({ resource: resourceFromAttributes({ 'service.name': 'upvertly' }), spanProcessors: [new PostHogSpanProcessor({ projectToken: token, ...(host ? { host } : {}), client: ph })] }).register();
}

/**
 * Один анализ это одна сессия (id анализа) и один трейс: все запросы к Claude внутри него лежат под спаном ai.analysis.
 * Человек это accounts.id кабинета, тот же, что в браузере. У анализа владельца платформы кабинета нет, он остаётся анонимным.
 */
export async function traced<T>(project: string, run: string, kind: string, fn: () => Promise<T>): Promise<T> {
  const ph = g.__llmTracing ? posthogClient() : null; if (!ph) return fn();
  let account: number | null = null;
  try { account = (await sql<{ account_id: number | null }>('select account_id from projects where id=$1', [project]))[0]?.account_id ?? null; } catch { /* без кабинета событие анонимное */ }
  return ph.withContext({ ...(account === null ? {} : { distinctId: String(account) }), properties: { $ai_session_id: run, analysis_kind: kind } }, () => trace.getTracer('upvertly').startActiveSpan('ai.analysis', async span => { try { return await fn(); } finally { span.end(); } }));
}
