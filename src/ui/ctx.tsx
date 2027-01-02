import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Kind, Profile, Run, RunInput, ServiceId, Status } from '../engine/types';
import type { Connection, PageRow } from '../server/analytics';
import type { Billing, PaidPlan } from '../server/billing';
import type { Links } from '../server/links';
import type { Cabinet } from '../server/products';
import type { Views } from '../admin/shared';

export type Api = {
  runs: () => Promise<Run[]>; run: (id: string) => Promise<Run>;
  create: (b: RunInput | { demo: Kind }) => Promise<{ id: string }>;
  createCreative: (meta: object, files: Blob[]) => Promise<{ id: string }>;
  /** Возвращает номер разбора: уже оценённый не перезаписывается, вместо него запускается новый. */
  retry: (id: string) => Promise<{ id: string }>; remove: (id: string) => Promise<unknown>;
  decide: (id: string, finding: string, status: Status, reason?: string | null) => Promise<unknown>;
  profile: () => Promise<Profile>; saveProfile: (p: Profile) => Promise<unknown>;
  file: (id: string, name: string) => string;
  consent: () => Promise<Views['consents']>; saveConsent: (allowed: boolean) => Promise<Views['consents']>;
  admin: { get: <K extends keyof Views>(view: K, params?: Record<string, string>) => Promise<Views[K]>; post: <T = unknown>(action: string, body?: object) => Promise<T> };
  /** Кто вошёл. На своём компьютере входа нет и почты тоже. */
  account: () => Promise<{ email: string | null; hosted: boolean }>; signOut: () => Promise<unknown>; removeAccount: () => Promise<unknown>;
  products: () => Promise<Cabinet>; addProduct: (name: string) => Promise<unknown>; pickProduct: (id: string) => Promise<unknown>; removeProduct: (id: string) => Promise<unknown>;
  analytics: () => Promise<Connection | null>; connect: (service: ServiceId, settings: Record<string, string>, secret: string) => Promise<Connection | null>; disconnect: () => Promise<unknown>; pages: () => Promise<PageRow[]>;
  billing: () => Promise<Billing>; buy: (plan: PaidPlan) => Promise<{ url: string | null }>; manage: () => Promise<{ url: string | null }>;
  feedback: () => Promise<{ ask: boolean }>; sendFeedback: (want: string, improve: string) => Promise<unknown>; skipFeedback: () => Promise<unknown>;
  links: () => Promise<Links>; unlink: (id: number) => Promise<unknown>;
  /** Витрина: готовые примеры без сервера. */
  showcase?: boolean;
};
type Ctx = { api: Api; path: string; go: (to: string) => void; href: (to: string) => string; say: (t: string) => void; seat: { me: Views['me'] | null; error: string; reload: () => Promise<void> } };
const C = createContext<Ctx | null>(null);
export const useApp = () => useContext(C)!;
export const Provider = C.Provider;

/** Выполняет действие, показывает ошибку и не даёт нажать кнопку дважды. */
export function useAct() {
  const { say } = useApp(), [busy, set] = useState('');
  const run = async (name: string, fn: () => Promise<unknown>, done?: string) => { if (busy) return false; set(name); try { await fn(); if (done) say(done); return true; } catch (e) { say(e instanceof Error ? e.message : 'Something went wrong'); return false; } finally { set(''); } };
  return { busy, run };
}

export function Link({ to, children, onClick, ...rest }: { to: string; children: ReactNode; className?: string; title?: string; onClick?: () => void; 'aria-current'?: 'page'; 'aria-label'?: string }) {
  const { go, href } = useApp();
  return <a href={href(to)} {...rest} onClick={e => { onClick?.(); if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); }}>{children}</a>;
}

/** Загружает данные и, пока every возвращает число, обновляет их с этим интервалом. */
export function useData<T>(load: () => Promise<T>, key: string, every?: (d: T) => number | false) {
  const [state, set] = useState<{ data?: T; error?: string }>({}), fn = useRef(load), ev = useRef(every); fn.current = load; ev.current = every;
  const [tick, bump] = useState(0);
  useEffect(() => {
    let on = true, t: ReturnType<typeof setTimeout>;
    const step = async () => {
      try { const data = await fn.current(); if (!on) return; set({ data }); const ms = ev.current?.(data); if (ms) t = setTimeout(step, ms); }
      catch (e) { if (on) set(s => ({ ...s, error: e instanceof Error ? e.message : 'Could not load the data' })); }
    };
    void step(); return () => { on = false; clearTimeout(t); };
  }, [key, tick]);
  return { ...state, reload: useCallback(() => bump(n => n + 1), []), set: useCallback((f: (d: T) => T) => set(s => s.data ? { ...s, data: f(s.data) } : s), []) };
}

export const KIND: Record<Kind, string> = { landing: 'Landing page', quiz: 'Quiz', funnel: 'Funnel', creative: 'Ad creative', path: 'Ad + page' };
export const LEVEL = { high: 'High impact', medium: 'Medium impact', low: 'Low impact' } as const;
export const CERT = { fact: ['Fact', 'Measured on the page'], inference: ['Inference', 'Follows from measurements'], hypothesis: ['Hypothesis', 'Run a test: sites differ'] } as const;
export const when = (iso: string) => new Date(iso).toLocaleString('en-US', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const adviceWord = (n: number) => `${n} ${n === 1 ? 'suggestion' : 'suggestions'}`;
