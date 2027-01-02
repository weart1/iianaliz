import { SeverityNumber, type Logger } from '@opentelemetry/api-logs';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs';

const g = globalThis as { __phLogs?: { provider: LoggerProvider; logger: Logger } | null };

/**
 * Отдельный логгер для PostHog Logs. Он не подключён ни к console, ни к глобальному провайдеру OpenTelemetry,
 * поэтому в PostHog уходят только строки, которые явно написаны через plog().
 * Без ключа или адреса ничего не делает, приложение работает как раньше.
 */
function setup() {
  if (g.__phLogs !== undefined) return g.__phLogs;
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim(), host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim()?.replace(/\/+$/, '');
  if (!token || !host) {
    if (process.env.NODE_ENV !== 'production') console.warn(`${token ? 'NEXT_PUBLIC_POSTHOG_HOST' : 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN'} variable required by PostHog is missing or un-configured, this causes logs to be silently missed. This error stops appearing once ${token ? 'NEXT_PUBLIC_POSTHOG_HOST' : 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN'} is configured`);
    return g.__phLogs = null;
  }
  try {
    const provider = new LoggerProvider({
      resource: resourceFromAttributes({ 'service.name': 'upvertly' }),
      processors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter({ url: `${host}/i/v1/logs`, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }) })],
    });
    // Пакет отправляется в фоне. Дожидаемся отправки только при остановке процесса, выходом занимается Next.js.
    for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => { void Promise.race([provider.shutdown(), new Promise(r => setTimeout(r, 3000))]).catch(() => {}); });
    return g.__phLogs = { provider, logger: provider.getLogger('upvertly') };
  } catch (e) {
    console.error('PostHog logs did not start:', e);
    return g.__phLogs = null;
  }
}

/** Строка в PostHog Logs. Ничего не ждёт и никогда не бросает ошибку. В атрибутах нет ни секретов, ни данных пользователей. */
export function plog(level: 'info' | 'warn' | 'error', body: string, attributes: Record<string, string | number | boolean> = {}): void {
  try {
    const l = setup(); if (!l) return;
    l.logger.emit({ body, severityNumber: level === 'error' ? SeverityNumber.ERROR : level === 'warn' ? SeverityNumber.WARN : SeverityNumber.INFO, severityText: level.toUpperCase(), attributes });
  } catch { /* логи не должны ломать работу */ }
}
