export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await (await import('./server/llm-tracing')).setupLlmTracing().catch(e => console.error('PostHog LLM tracing did not start:', e));
    (await import('./server/ph-logs')).plog('info', 'server started', { node_env: process.env.NODE_ENV ?? '' });
    await (await import('./server/runs')).resume();
  }
}

// Ошибки серверных компонентов, route handlers и server actions уходят в PostHog Error Tracking.
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routerKind: string; routePath: string; routeType: string }) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    (await import('./server/track')).posthogClient()?.captureException(err, { properties: { $request_path: request.path, $request_method: request.method, router_kind: context.routerKind, route_path: context.routePath, route_type: context.routeType } });
  } catch {
    // Аналитика не должна ломать обработку запроса.
  }
}
