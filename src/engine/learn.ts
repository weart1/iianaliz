import type { Tune, Tunes } from './brain';
import type { Level } from './types';
import { ALL_RULES, LIMITS, ruleName } from './rules';
import { replay, type Meta, type Snap } from './replay';

/** Проверенный пример: на этом экране замечание действительно нужно или, наоборот, лишнее. */
export type Example = { run: string; key: string; rule: string; expected: boolean; site: string; country: string; niche: string };
export type Pages = Map<string, { snaps: Snap[]; meta: Meta }>;
export type Change = { rule: string; name: string; what: 'limit' | 'off' | 'level'; from: string; to: string; fixed: number; broke: number; examples: number; sites: number };

/** Сколько данных нужно, чтобы вывод не был случайностью. */
export const NEED = { rule: 5, ruleSites: 3, set: 30, setSites: 5, tasks: 50, sites: 10, ai: 20, slice: 10, drop: 3, trialDays: 7, trialRuns: 20, pairs: 20, gapHours: 24 };

type Mark = { member: number; expected: boolean; at: number };
export type Verdict = { state: 'open' | 'second' | 'dispute' | 'done'; expected?: boolean; trust?: 'high' | 'medium' };
/** Двое согласны: доверие высокое. Разошлись: нужен третий. Один человек может подтвердить себя сам, но не раньше чем через сутки. */
export function verdict(marks: Mark[], solo: boolean): Verdict {
  const byMember = new Map<number, Mark>(); for (const m of [...marks].sort((a, b) => a.at - b.at)) byMember.set(m.member, m);
  const all = [...byMember.values()]; if (!all.length) return { state: 'open' };
  const yes = all.filter(m => m.expected).length, no = all.length - yes;
  if (Math.max(yes, no) > 1 && yes !== no) return { state: 'done', expected: yes > no, trust: 'high' };
  if (all.length > 1) return { state: 'dispute' };
  const own = marks.filter(m => m.member === all[0].member).sort((a, b) => a.at - b.at), last = own.at(-1)!, prev = own.at(-2);
  if (solo && prev && prev.expected === last.expected && last.at - prev.at >= NEED.gapHours * 3_600_000) return { state: 'done', expected: last.expected, trust: 'medium' };
  return { state: 'second' };
}

/** Каппа Коэна: насколько люди согласны сверх случайного совпадения. */
export function kappa(pairs: [boolean, boolean][]): number | null {
  if (!pairs.length) return null; const n = pairs.length, same = pairs.filter(([a, b]) => a === b).length / n, yes = pairs.reduce((s, [a, b]) => s + +a + +b, 0) / (2 * n), chance = yes * yes + (1 - yes) * (1 - yes);
  return chance === 1 ? 1 : (same - chance) / (1 - chance);
}

const sitesOf = (e: Example[]) => new Set(e.map(x => x.site)).size;
const fired = (ex: Example[], pages: Pages, tune: Tunes, only?: string) => { const memo = new Map<string, Set<string>>(); return ex.map(e => { let h = memo.get(e.run); if (!h) { const p = pages.get(e.run); h = p ? replay(p.snaps, p.meta, tune, only) : new Set(); memo.set(e.run, h); } return h.has(e.key); }); };
const LEVELS: Level[] = ['high', 'medium', 'low'], LEVEL_NAME = { high: 'сильное', medium: 'среднее', low: 'слабое' };

/**
 * Подбирает настройки проверок по примерам. Каждая проверка настраивается отдельно, и только если данных хватает:
 * порог меняется, когда он исправляет хотя бы два ответа на двух сайтах; проверка с большинством лишних советов выключается.
 */
export function learn(examples: Example[], pages: Pages, base: Tunes): { tune: Tunes; changes: Change[] } {
  const tune: Tunes = structuredClone(base), changes: Change[] = [];
  for (const { id, name } of ALL_RULES) {
    const ex = examples.filter(e => e.rule === id && pages.has(e.run)), limit = LIMITS[id]; if (ex.length < NEED.rule || sitesOf(ex) < NEED.ruleSites || tune[id]?.off) continue;
    const run = (t: Tune) => fired(ex, pages, { ...tune, [id]: t }, id), good = (h: boolean[]) => h.filter((v, i) => v === ex[i].expected).length;
    const put = (what: Change['what'], from: string, to: string, was: boolean[], now: boolean[]) => changes.push({ rule: id, name, what, from, to, fixed: ex.filter((e, i) => was[i] !== e.expected && now[i] === e.expected).length, broke: ex.filter((e, i) => was[i] === e.expected && now[i] !== e.expected).length, examples: ex.length, sites: sitesOf(ex) });
    let cur: Tune = tune[id] ?? {}, hits = run(cur);
    if (limit) {
      const now = cur.limit ?? limit.value, grid = Array.from({ length: Math.floor((limit.max - limit.min) / limit.step) + 1 }, (_, i) => limit.min + i * limit.step).map(v => { const h = run({ ...cur, limit: v }); return { v, h, n: good(h) }; });
      const top = Math.max(...grid.map(g => g.n)), near = [...grid].filter(g => g.n === top).sort((a, b) => Math.abs(a.v - now) - Math.abs(b.v - now))[0];
      // Берём середину участка с тем же результатом: на краю порог держится на одном примере.
      const at = grid.indexOf(near); let lo = at, hi = at; while (grid[lo - 1]?.n === top) lo--; while (grid[hi + 1]?.n === top) hi++;
      const best = grid[Math.round((lo + hi) / 2)], helped = ex.filter((e, i) => hits[i] !== e.expected && best.h[i] === e.expected);
      if (best.v !== now && top - good(hits) >= 2 && sitesOf(helped) >= 2) { put('limit', `${now} ${limit.unit}`, `${best.v} ${limit.unit}`, hits, best.h); cur = { ...cur, limit: best.v }; hits = best.h; }
    }
    const shown = ex.filter((_, i) => hits[i]), right = shown.filter(e => e.expected).length / (shown.length || 1);
    if (shown.length >= NEED.rule && sitesOf(shown) >= NEED.ruleSites) {
      if (right < .5) { const none = ex.map(() => false); put('off', 'включена', 'выключена', hits, none); cur = { ...cur, off: true }; }
      else if (right < .7 && cur.level !== 'low') { put('level', cur.level ? LEVEL_NAME[cur.level] : 'как у проверки', LEVEL_NAME.low, hits, hits); cur = { ...cur, level: LEVELS[2] }; }
    }
    if (Object.keys(cur).length) tune[id] = cur;
  }
  return { tune, changes };
}

export type Slice = { name: string; tasks: number; was: number; now: number };
export type Score = { tasks: number; sites: number; was: number; now: number; diff: number; low: number; high: number; extraWas: number; extraNow: number; missedWas: number; missedNow: number; countries: Slice[]; niches: Slice[]; rules: Slice[] };
/** Одно зерно на всех: повторный подсчёт на тех же задачах даёт тот же интервал. */
function random(seed: number) { return () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Сравнивает две версии на одних и тех же задачах. Сайты перевыбираются целиком: задачи одного сайта похожи и считаются одним голосом. */
export function compare(ex: Example[], was: boolean[], now: boolean[]): Score {
  const a = ex.map((e, i) => +(was[i] === e.expected)), b = ex.map((e, i) => +(now[i] === e.expected)), n = ex.length || 1, sum = (v: number[]) => v.reduce((s, x) => s + x, 0), pc = (v: number, of = n) => v / of * 100;
  const groups = [...new Set(ex.map(e => e.site))].map(s => ex.reduce((g, e, i) => e.site === s ? { d: g.d + b[i] - a[i], n: g.n + 1 } : g, { d: 0, n: 0 })), rnd = random(20261230), many: number[] = [];
  if (groups.length) for (let k = 0; k < 4000; k++) { let d = 0, m = 0; for (let j = 0; j < groups.length; j++) { const g = groups[Math.floor(rnd() * groups.length)]; d += g.d; m += g.n; } many.push(d / m * 100); }
  many.sort((x, y) => x - y);
  const cut = (of: (e: Example) => string): Slice[] => [...new Set(ex.map(of))].map(name => { const at = ex.flatMap((e, i) => of(e) === name ? [i] : []); return { name, tasks: at.length, was: pc(sum(at.map(i => a[i])), at.length), now: pc(sum(at.map(i => b[i])), at.length) }; }).sort((x, y) => y.tasks - x.tasks);
  const wrong = (h: boolean[], v: boolean) => ex.filter((e, i) => h[i] === v && e.expected !== v).length;
  return { tasks: ex.length, sites: groups.length, was: pc(sum(a)), now: pc(sum(b)), diff: pc(sum(b) - sum(a)), low: many[Math.floor(many.length * .025)] ?? 0, high: many[Math.floor(many.length * .975)] ?? 0,
    extraWas: wrong(was, true), extraNow: wrong(now, true), missedWas: wrong(was, false), missedNow: wrong(now, false), countries: cut(e => e.country || 'Не указана'), niches: cut(e => e.niche || 'Не указана'), rules: cut(e => ruleName(e.rule)) };
}
export const answers = (ex: Example[], pages: Pages, tune: Tunes) => fired(ex, pages, tune);

export type AiPart = { tasks: number; usd: number; usdBase: number; rejected: number; rejectedBase: number };
export type Gate = { ok: boolean; name: string; text: string };
const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString('ru-RU').replace('-', '−'), pt = (n: number) => `${n > 0 ? '+' : ''}${f1(n)}`;
/** Условия, при которых версию можно выпускать. Проценты здесь это доля совпавших с экспертами ответов. */
export function gates(s: Score, ai: AiPart | null, needAi: boolean): Gate[] {
  const worse = (list: Slice[]) => list.filter(c => c.tasks >= NEED.slice && c.now - c.was < -NEED.drop).map(c => c.name), weak = worse([...s.countries, ...s.niches]), broken = worse(s.rules), out: Gate[] = [
    { ok: s.tasks >= NEED.tasks && s.sites >= NEED.sites, name: 'Задач достаточно', text: `${s.tasks} задач с ${s.sites} сайтов, нужно ${NEED.tasks} с ${NEED.sites}` },
    { ok: s.low > 0, name: 'Стало точнее, и это не случайность', text: `Точность изменилась на ${pt(s.diff)} пункта. С учётом случайности это от ${pt(s.low)} до ${pt(s.high)}, а нужно, чтобы даже нижняя граница была выше нуля` },
    { ok: !weak.length, name: 'Ни один рынок не пострадал', text: weak.length ? `Хуже больше чем на ${NEED.drop} пункта: ${weak.join(', ')}` : `Смотрим страны и товары, где от ${NEED.slice} задач. Допустимо не больше ${NEED.drop} пунктов вниз` },
    { ok: !broken.length, name: 'Ни одна проверка не испортилась', text: broken.length ? `Хуже больше чем на ${NEED.drop} пункта: ${broken.join(', ')}` : 'Успех одной проверки не прячет провал другой' }
  ];
  if (needAi) out.push({ ok: !!ai && ai.tasks >= NEED.ai, name: 'Проверены ответы Claude', text: ai ? `${ai.tasks} задач по текстам, нужно ${NEED.ai}` : 'Инструкции или образцы изменились, поэтому нужен ключ API и повторный экзамен' });
  if (ai) out.push({ ok: ai.rejected <= ai.rejectedBase, name: 'Claude не стал чаще выдумывать', text: `Отклонено проверкой: ${ai.rejected}, у прежней версии ${ai.rejectedBase}` }, { ok: ai.usd <= ai.usdBase * 1.2 + .01, name: 'Цена не выросла', text: `$${ai.usd.toFixed(2)} против $${ai.usdBase.toFixed(2)}, допустимо до 20% сверху` });
  return out;
}
