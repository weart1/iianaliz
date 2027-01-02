import posthog from 'posthog-js';

// Без токена PostHog не запускается: пустой или подставной ключ молча отключил бы аналитику.
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();

if (token) {
  posthog.init(token, {
    ...(host ? { api_host: host } : {}),
    ui_host: host?.includes('eu.') ? 'https://eu.posthog.com' : 'https://us.posthog.com',
    defaults: '2026-08-30',
    // Запросы к нашему же серверу несут id человека и сеанса (X-POSTHOG-DISTINCT-ID, X-POSTHOG-SESSION-ID).
    tracing_headers: [location.hostname],
    // Ошибки, которые никто не перехватил, попадают в Error Tracking.
    capture_exceptions: true,
    debug: process.env.NODE_ENV === 'development'
  });
} else if (process.env.NODE_ENV === 'development') {
  console.error('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured');
}
