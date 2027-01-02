import type { Kind } from '../engine/types';

/** Админка остаётся на русском, кабинет клиента на английском. */
export const num = (n: number, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d }).replace(/\u00a0/g, ' ');
export const plural = (n: number, one: string, few: string, many: string) => { const a = Math.abs(n) % 100, b = a % 10; return `${num(n)} ${a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many}`; };
export const KIND: Record<Kind, string> = { landing: 'Лендинг', quiz: 'Квиз', funnel: 'Воронка', creative: 'Креатив', path: 'Реклама и страница' };
export const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
