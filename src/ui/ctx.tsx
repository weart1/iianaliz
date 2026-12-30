import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Kind, Profile, Run, RunInput, Status } from '../engine/types';

export type Api = {
  runs: () => Promise<Run[]>; run: (id: string) => Promise<Run>;
  create: (b: RunInput | { demo: Kind }) => Promise<{ id: string }>;
  retry: (id: string) => Promise<unknown>; remove: (id: string) => Promise<unknown>;
  decide: (id: string, finding: string, status: Status, reason?: string | null) => Promise<unknown>;
  profile: () => Promise<Profile>; saveProfile: (p: Profile) => Promise<unknown>;
  file: (id: string, name: string) => string;
  /** Витрина: готовые примеры без сервера. */
  showcase?: boolean;
};
type Ctx = { api: Api; path: string; go: (to: string) => void; href: (to: string) => string; say: (t: string) => void };
const C = createContext<Ctx | null>(null);
export const useApp = () => useContext(C)!;
export const Provider = C.Provider;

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
      catch (e) { if (on) set(s => ({ ...s, error: e instanceof Error ? e.message : 'Не удалось загрузить' })); }
    };
    void step(); return () => { on = false; clearTimeout(t); };
  }, [key, tick]);
  return { ...state, reload: useCallback(() => bump(n => n + 1), []), set: useCallback((f: (d: T) => T) => set(s => s.data ? { ...s, data: f(s.data) } : s), []) };
}

export const KIND: Record<Kind, string> = { landing: 'Лендинг', quiz: 'Квиз', funnel: 'Воронка' };
export const LEVEL = { high: 'Сильное влияние', medium: 'Среднее влияние', low: 'Слабое влияние' } as const;
export const CERT = { fact: ['Факт', 'Измерено на странице'], inference: ['Вывод', 'Следует из измерений'], hypothesis: ['Гипотеза', 'Проверьте тестом: у разных сайтов бывает по-разному'] } as const;
export const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
export const adviceWord = (n: number) => { const a = n % 100, b = n % 10; return `${n} ${a > 10 && a < 20 ? 'советов' : b === 1 ? 'совет' : b > 1 && b < 5 ? 'совета' : 'советов'}`; };
