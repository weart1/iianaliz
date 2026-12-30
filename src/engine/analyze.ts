import type { Check, Draft, Finding, Profile, Result, RunInput, Scan, Screen } from './types';
import { Live, openContext } from './capture';
import { UserError, parseUrl } from './safety';
import { advise, aiReady } from './ai';
import { mismatch, pageOf, runRules, type Ctx } from './rules';
import { contactInputs, quizRules, type Step } from './quiz';
import { worstStep } from './funnel';

export type Opts = { dir: string; signal?: AbortSignal; onStage?: (s: string) => unknown };
const LEVEL = { high: 3, medium: 2, low: 1 }, MAX_STEPS = 24;
type Item = { at: number; draft: Draft };

export const ready = (c: Check[]) => { const all = c.reduce((s, i) => s + i.weight, 0); return all ? Math.round(c.filter(i => i.ok).reduce((s, i) => s + i.weight, 0) / all * 100) : 0; };
const place = (s: Scan, d: Draft) => { const e = s.els.find(e => d.targets.includes(e.id)); return s.blocks.find(b => b.id === e?.block)?.name || (d.targets[0] === s.overlay ? 'Поверх страницы' : ''); };

export async function analyze(input: RunInput, profile: Profile, o: Opts): Promise<Result> {
  const stage = async (s: string) => { await o.onStage?.(s); };
  if (!input.steps.some(s => s.url.trim())) throw new UserError('Добавьте хотя бы одну ссылку');
  const ctx = await openContext(input.device); o.signal?.addEventListener('abort', () => void ctx.close().catch(() => {}));
  try {
    const page = await ctx.newPage(); page.on('dialog', d => d.dismiss().catch(() => {})); ctx.on('page', p => { if (p !== page) p.close().catch(() => {}); });
    const live = new Live(page, o.dir, input.device);
    return input.kind === 'quiz' ? await quiz(live, input, profile, stage) : await pages(live, input, profile, stage);
  } finally { await ctx.close().catch(() => {}); }
}

async function think(live: Live, scan: Scan, p: Profile, have: Draft[], state: { ai: Result['ai'] }) {
  if (!aiReady() || state.ai === 'failed') return [];
  try { const d = await advise(scan, live.image()!, p, have.map(h => h.title)); state.ai = 'ok'; return d; }
  catch (e) { console.error('Разбор текста через Claude не удался:', e instanceof Error ? e.message : e); state.ai = 'failed'; return []; }
}

function finish(raw: (Omit<Finding, 'n'> & { rank: number })[], screens: Screen[], checks: Check[], ai: Result['ai'], notes: string[]): Result {
  const sorted = raw.sort((a, b) => b.rank - a.rank || a.screen - b.screen || a.box.y - b.box.y);
  return { screens, findings: sorted.map(({ rank: _, ...f }, i) => ({ ...f, n: i + 1 })), checks, ready: ready(checks), ai, notes };
}

async function shoot(live: Live, scan: Scan, items: Item[], n: number, share = 0) {
  const out: (Omit<Finding, 'n'> & { rank: number })[] = [];
  for (const { draft } of items) {
    const id = `s${n}-${out.length + 1}`, pic = await live.compare(draft, id); if (!pic) continue;
    const { targets: _t, patch: _p, frame: _f, ...rest } = draft; out.push({ ...rest, id, screen: n, status: 'new', where: place(scan, draft), ...pic, rank: LEVEL[draft.level] * (1 + 2 * share) + (draft.rule === 'overlay' ? .5 : 0) });
  }
  return out;
}

async function pages(live: Live, input: RunInput, profile: Profile, stage: (s: string) => Promise<void>): Promise<Result> {
  const screens: Screen[] = [], checks: Check[] = [], raw: Awaited<ReturnType<typeof shoot>> = [], state: { ai: Result['ai'] } = { ai: 'off' }, notes: string[] = [];
  const worst = input.kind === 'funnel' ? worstStep(input.steps.map(s => s.visits)) : null; let prev: Ctx | null = null;
  for (const [n, s] of input.steps.entries()) {
    if (!s.url.trim()) { screens.push({ n, title: s.title || `Шаг ${n + 1}`, url: '', file: '', w: 0, h: 0, view: 0, visits: s.visits, role: 'step' }); prev = null; continue; }
    const label = input.kind === 'funnel' ? `Шаг ${n + 1} из ${input.steps.length}: ` : ''; const url = parseUrl(s.url).href;
    await stage(`${label}открываем страницу`); await live.open(url); const scan = await live.scan(), pic = await live.whole(`screen-${n}.webp`);
    screens.push({ n, title: s.title || scan.title || url, url, ...pic, view: scan.view, visits: s.visits, role: 'step' });
    if (scan.h > 8000) notes.push(`Страница «${s.title || scan.title}» очень длинная: разобраны первые 8 000 пикселей.`);
    await stage(`${label}ищем проблемы`);
    const c: Ctx = { scan, profile, device: input.device, page: pageOf(scan, n === 0) }, r = runRules(c), found = [...r.drafts]; checks.push(...r.checks);
    if (prev) { const m = mismatch(prev, c); checks.push({ rule: 'promise', name: 'Страницы продолжают друг друга', weight: 2, ok: !m }); if (m && !found.some(f => f.rule === 'headline')) found.push(m); }
    if (aiReady()) { await stage(`${label}Claude читает текст`); found.push(...await think(live, scan, profile, found, state)); }
    await stage(`${label}рисуем, как исправить`);
    raw.push(...await shoot(live, scan, found.map(draft => ({ at: n, draft })), n, worst && worst.at === n ? worst.share : 0)); prev = c;
  }
  return finish(raw, screens, checks, state.ai, notes);
}

/** Проходит квиз первым вариантом ответа. Контакты не заполняет и формы не отправляет. */
async function walk(live: Live, url: string, visit: (s: Step, i: number) => Promise<void | false>) {
  await live.open(url);
  for (let i = 0; i < MAX_STEPS; i++) {
    const scan = await live.scan(), options = await live.options(), next = await live.next(), inputs = scan.els.filter(e => e.role === 'input' && !e.fixed && !['radio', 'checkbox'].includes(e.type));
    const role: Step['role'] = contactInputs(scan).length ? 'contact' : options.length > 1 || inputs.length ? 'question' : i === 0 && next ? 'start' : 'result';
    if (await visit({ scan, options, role }, i) === false) return;
    if (role === 'contact' || role === 'result') return;
    const before = await live.sign(), was = options.map(o => o.id).join(), moved = async () => { for (let t = 0; t < 12; t++) { await live.page.waitForTimeout(100); if (await live.sign() !== before) return true; } return false; };
    if (role === 'question' && options.length) await live.click(options[0].id); else for (const f of inputs) await live.fill(f.id, f.type === 'number' ? '30' : f.type === 'date' ? '1990-01-01' : 'тест');
    if (role === 'question' && options.length && await moved() && (await live.options()).map(o => o.id).join() !== was) continue;
    const go = await live.next(); if (go) await live.click(go.id);
    if (!await moved()) return;
  }
}

/** При втором проходе те же элементы могли получить другие номера. Ищем их по тексту, а если экран другой, совет не рисуем. */
export function remap(d: Draft, was: Step, now: Step): Draft | null {
  type Any = { id: string; text: string; role?: string }; const all = (s: Step): Any[] => [...s.scan.els, ...s.options.filter(o => !s.scan.els.some(e => e.id === o.id))];
  const old = all(was), cur = all(now), ids = [...d.targets, ...(d.frame ?? []), ...d.patch.map(p => p.el)], map = new Map<string, string>();
  for (const id of ids) {
    const o = old.find(e => e.id === id); if (!o) { if (id === was.scan.overlay && now.scan.overlay) map.set(id, now.scan.overlay); else return null; continue; }
    const c = cur.find(e => e.id === id && e.text === o.text) ?? cur.find(e => e.text === o.text && e.role === o.role); if (!c) return null; map.set(id, c.id);
  }
  return { ...d, targets: d.targets.map(t => map.get(t)!), frame: d.frame?.map(t => map.get(t)!), patch: d.patch.map(p => ({ ...p, el: map.get(p.el)! })) };
}

async function quiz(live: Live, input: RunInput, profile: Profile, stage: (s: string) => Promise<void>): Promise<Result> {
  const url = parseUrl(input.steps[0].url).href, steps: Step[] = [], screens: Screen[] = [], state: { ai: Result['ai'] } = { ai: 'off' }, items: Item[] = [], common: Check[] = [];
  await walk(live, url, async (s, i) => {
    await stage(`Проходим квиз: экран ${i + 1}`); steps.push(s); const pic = await live.whole(`screen-${i}.webp`), q = steps.filter(x => x.role === 'question').length;
    screens.push({ n: i, title: { start: 'Начало', question: `Вопрос ${q}`, contact: 'Контакты', result: 'Результат' }[s.role], url, ...pic, view: s.scan.view, visits: null, role: s.role });
    const r = runRules({ scan: s.scan, profile, device: input.device, page: 'quiz' }, items.map(x => x.draft.rule)); r.drafts.forEach(draft => items.push({ at: i, draft }));
    for (const c of r.checks) { const old = common.find(x => x.rule === c.rule); if (old) old.ok &&= c.ok; else common.push(c); }
  });
  if (!steps.some(s => s.role === 'question')) throw new UserError('Не нашли вопросов на этой странице. Дайте ссылку прямо на первый экран квиза');
  const r = quizRules(steps, profile); items.push(...r.drafts); const raw: Awaited<ReturnType<typeof shoot>> = [], last = Math.max(...items.map(x => x.at), 0), later: { at: number; to: number }[] = [];
  if (items.length) await walk(live, url, async (s, i) => {
    if (i > last + 1) return false; await stage(`Рисуем, как исправить: экран ${i + 1}`);
    const mine = items.filter(x => x.at === i).flatMap(x => { const draft = remap(x.draft, steps[i], s); return draft ? [{ ...x, draft }] : []; }); mine.forEach(x => { if (x.draft.skipTo !== undefined) later.push({ at: i, to: x.draft.skipTo }); }); raw.push(...await shoot(live, s.scan, mine, i));
    for (const w of later.filter(w => w.to === i)) for (const f of raw.filter(f => f.screen === w.at && f.skipTo === i)) f.after = await live.topOf(`${f.id}-b.webp`, f.before.h);
  });
  return finish(raw, screens, [...common, ...r.checks], state.ai, r.notes);
}
