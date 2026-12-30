export type Drop = { from: number; to: number; lost: number; rate: number };

/** Потери между соседними шагами. Там, где чисел нет или их стало больше, потерю не считаем. */
export function drops(v: (number | null)[]): (Drop | null)[] {
  return v.slice(1).map((to, i) => { const from = v[i]; return from === null || to === null || from <= 0 || to > from ? null : { from, to, lost: from - to, rate: (from - to) / from }; });
}

/**
 * Шаг, после которого уходит больше всего людей относительно обычной потери воронки.
 * Первый переход почти всегда самый большой в штуках, поэтому сравниваем доли, а при равенстве берём число людей.
 */
export function worstStep(v: (number | null)[]): { at: number; share: number } | null {
  const all = drops(v).map((d, at) => ({ d, at })).filter((x): x is { d: Drop; at: number } => !!x.d && x.d.from >= 30); if (!all.length) return null;
  const w = all.sort((a, b) => b.d.rate - a.d.rate || b.d.lost - a.d.lost)[0]; return { at: w.at, share: w.d.rate };
}

/** Сколько заказов добавится, если на шаге удержать долю keep из ушедших, а дальше всё останется как сейчас. */
export function gain(v: (number | null)[], at: number, keep = .1): number | null {
  const d = drops(v)[at], last = v.at(-1); if (!d || last == null || !d.to) return null; return d.lost * keep * (last / d.to);
}
export const FEW = 100;
