import type { Level, Source } from './types';

/** Настройка одной проверки: выключена, другой порог или другая сила. */
export type Tune = { off?: boolean; limit?: number; level?: Level };
export type Tunes = Record<string, Tune>;
/** Проверенный разбор, который Claude получает как образец. ok: совет был верным. */
export type Sample = { ok: boolean; section?: string; country: string; niche: string; was: string; advice: string; fix: string };
export type Fact = { rule: string; text: string; country: string; language: string; niche: string; source: Source };
/** Всё, что отличает одну версию ИИ от другой, и утверждённые факты. */
export type Brain = { version: number; tune: Tunes; instructions: string; samples: Sample[]; facts: Fact[] };
/** Пустая строка инструкций означает исходные инструкции из ai.ts. */
export const BASE: Brain = { version: 1, tune: {}, instructions: '', samples: [], facts: [] };

/** Образцы того же раздела и рынка полезнее, поэтому они идут первыми. Верных и неверных берём поровну. */
export function pickSamples(all: Sample[], country: string, niche: string, section = '', n = 8) {
  const near = (s: Sample) => +(!!section && s.section === section) * 3 + +(s.country === country) * 2 + +(s.niche === niche), sorted = [...all].sort((a, b) => near(b) - near(a)), half = Math.ceil(n / 2);
  const good = sorted.filter(s => s.ok), bad = sorted.filter(s => !s.ok), g = good.slice(0, Math.max(half, n - bad.length)); return [...g, ...bad.slice(0, n - g.length)];
}
