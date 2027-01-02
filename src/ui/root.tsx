'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import { App } from './app';
import type { Api } from './ctx';

/** Файлы уходят обычной формой, а описание рядом с ними. */
const pack = (meta: object, files: Blob[]) => { const f = new FormData(); f.set('meta', JSON.stringify(meta)); files.forEach((b, i) => f.append('file', b, `frame-${i}.jpg`)); return f; };
async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response; try { r = await fetch(url, { method, headers: body === undefined || body instanceof FormData ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) }); } catch { throw new Error('The server is not responding. Please try again in a minute'); }
  const d = await r.json().catch(() => null); if (r.status === 401 && url.startsWith('/api/admin/')) dispatchEvent(new Event('admin-out')); else if (r.status === 401) location.assign('/login'); if (d?.upgrade) await upgrade(); if (!r.ok) throw new Error(d?.error || 'The request did not work'); return d as T;
}
/** Бесплатные страницы кончились: открываем оплату Pro в Stripe. Если оплата недоступна, показываем тарифы. */
async function upgrade() { const r = await call<{ url: string | null }>('/api/billing', 'POST', { plan: 'pro' }).catch(() => null); location.assign(r?.url ?? '/plan'); }
const api: Api = {
  runs: () => call('/api/runs'), run: id => call(`/api/runs/${id}`), create: b => call('/api/runs', 'POST', b), createCreative: (meta, files) => call('/api/creatives', 'POST', pack(meta, files)),
  retry: id => call(`/api/runs/${id}`, 'POST', { action: 'retry' }), remove: id => call(`/api/runs/${id}`, 'DELETE'),
  decide: (id, finding, status, reason = null) => call(`/api/runs/${id}`, 'POST', { action: 'decide', finding, status, reason }),
  profile: () => call('/api/project'), saveProfile: p => call('/api/project', 'PUT', p), file: (id, n) => `/api/files/${id}/${n}`,
  consent: () => call('/api/consent'), saveConsent: allowed => call('/api/consent', 'PUT', { allowed }),
  products: () => call('/api/products'), addProduct: name => call('/api/products', 'POST', { name }), pickProduct: id => call('/api/products', 'PUT', { id }), removeProduct: id => call('/api/products', 'DELETE', { id }),
  analytics: () => call('/api/analytics'), connect: (service, settings, secret) => call('/api/analytics', 'PUT', { service, settings, secret }), disconnect: () => call('/api/analytics', 'DELETE'), pages: () => call('/api/analytics?pages=1'),
  billing: () => call('/api/billing'), buy: plan => call('/api/billing', 'POST', { plan }), manage: () => call('/api/billing', 'POST', { manage: true }),
  feedback: () => call('/api/feedback'), sendFeedback: (want, improve) => call('/api/feedback', 'POST', { want, improve }), skipFeedback: () => call('/api/feedback', 'POST', { skip: true }),
  links: () => call('/api/links'), unlink: id => call('/api/links', 'DELETE', { id }),
  account: () => call('/api/account'), signOut: () => call('/api/auth/logout', 'POST', {}), removeAccount: () => call('/api/account', 'DELETE'),
  admin: { get: (v, p) => call(`/api/admin/${v}${p ? `?${new URLSearchParams(p)}` : ''}`), post: (a, b = {}) => call(`/api/admin/${a}`, 'POST', b) }
};
const same = (to: string) => to;
export function Root() {
  const router = useRouter(), path = usePathname(), go = useCallback((to: string) => router.push(to), [router]);
  // Только что зарегистрировался: один раз сообщаем рекламе о регистрации. В остальное время пикселя в кабинете нет.
  useEffect(() => { if (/(^|;\s*)upvertly_new=signup_/.test(document.cookie)) { const s = document.createElement('script'); s.src = '/brand/pixel.js'; document.head.append(s); } }, []);
  return <App api={api} path={path} go={go} href={same} />;
}
