'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { App } from './app';
import type { Api } from './ctx';

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response; try { r = await fetch(url, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw new Error('Сервер не отвечает. Проверьте, что он запущен'); }
  const d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.error || 'Не получилось выполнить запрос'); return d as T;
}
const api: Api = {
  runs: () => call('/api/runs'), run: id => call(`/api/runs/${id}`), create: b => call('/api/runs', 'POST', b),
  retry: id => call(`/api/runs/${id}`, 'POST', { action: 'retry' }), remove: id => call(`/api/runs/${id}`, 'DELETE'),
  decide: (id, finding, status, reason = null) => call(`/api/runs/${id}`, 'POST', { action: 'decide', finding, status, reason }),
  profile: () => call('/api/project'), saveProfile: p => call('/api/project', 'PUT', p), file: (id, n) => `/api/files/${id}/${n}`
};
const same = (to: string) => to;
export function Root() {
  const router = useRouter(), path = usePathname(), go = useCallback((to: string) => router.push(to), [router]);
  return <App api={api} path={path} go={go} href={same} />;
}
