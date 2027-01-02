import { BASE, type Brain } from './brain';
import { depthOf, SERVICES } from './traffic';
import type { Check, Draft, Finding, Profile, Result, RunInput, Scan, Screen, Traffic, Usage } from './types';
import { Live, openContext } from './capture';
import { UserError, parseUrl } from './safety';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { adviseAll, aiReady, type View } from './ai';
import { sectionOf, sum, type Feedback, type Section } from './claude';
import { factsFor, mismatch, pageOf, runRules, type Ctx } from './rules';
import { aiKey, type Snap } from './replay';
import { contactInputs, quizRules, secretInputs, type Step } from './quiz';
import { worstStep } from './funnel';

export type Opts = { dir: string; signal?: AbortSignal; onStage?: (s: string) => unknown; brain?: Brain; traffic?: Traffic | null; onSnap?: (s: Snap) => unknown;
  /** Общий анализ с рекламой: получает экраны и названия найденного, возвращает советы о связи с рекламой. */
  bridge?: (scans: Scan[], found: string[]) => Promise<Item[]>;
  /** Онбординг может состоять из одних объяснений, без вопросов. */
  intro?: boolean;
  /** Не спрашивать Claude о словах: ответы учебного примера написаны заранее. */
  quiet?: boolean;
  /** Решения клиента по прежним советам для этого продукта. */
  feedback?: Feedback };
/** Всё, что нужно на каждом шаге разбора: версия ИИ, профиль рынка и то, что накопилось по дороге. */
type Job = { profile: Profile; brain: Brain; stage: (s: string) => Promise<void>; snap: (s: Snap) => Promise<void>; ai: Result['ai']; usage?: Usage; traffic?: Traffic | null; bridge?: Opts['bridge']; intro?: boolean; quiet?: boolean; section: Section; feedback?: Feedback };
const LEVEL = { high: 3, medium: 2, low: 1 }, MAX_STEPS = 45;
export type Item = { at: number; draft: Draft };
/** Одно место, одна правка: совет о связи с рекламой важнее такого же совета о словах. */
const without = (found: Draft[], joined: Draft[]) => found.filter(d => !(d.rule === 'headline' || d.rule === 'promise' || d.by === 'ai') || !joined.some(j => j.patch[0]?.op === 'text' && d.targets.some(t => j.targets.includes(t))));

export const ready = (c: Check[]) => { const all = c.reduce((s, i) => s + i.weight, 0); return all ? Math.round(c.filter(i => i.ok).reduce((s, i) => s + i.weight, 0) / all * 100) : 0; };
const place = (s: Scan, d: Draft) => { const e = s.els.find(e => d.targets.includes(e.id)); return s.blocks.find(b => b.id === e?.block)?.name || (d.targets[0] === s.overlay ? 'On top of the page' : ''); };

export async function analyze(input: RunInput, profile: Profile, o: Opts): Promise<Result> {
  const stage = async (s: string) => { await o.onStage?.(s); };
  if (!input.steps.some(s => s.url.trim())) throw new UserError('Add at least one link');
  const ctx = await openContext(input.device); o.signal?.addEventListener('abort', () => void ctx.close().catch(() => {}));
  try {
    const page = await ctx.newPage(); page.on('dialog', d => d.dismiss().catch(() => {})); ctx.on('page', p => { if (p !== page) p.close().catch(() => {}); });
    const live = new Live(page, o.dir, input.device);
    const job: Job = { profile, brain: o.brain ?? BASE, stage, snap: async s => { await o.onSnap?.(s); }, ai: 'off', traffic: o.traffic, bridge: o.bridge, intro: o.intro, quiet: o.quiet, section: sectionOf(input.kind, o.intro), feedback: o.feedback };
    return input.kind === 'quiz' ? await quiz(live, input, job) : await pages(live, input, job);
  } finally { await ctx.close().catch(() => {}); }
}

async function think(views: View[], found: string[], job: Job): Promise<Item[]> {
  if (!aiReady() || job.quiet || job.ai === 'failed') return [];
  try {
    const r = await adviseAll(views, { section: job.section, profile: job.profile, found, stat: views.length > 1 ? null : job.traffic?.pages[views[0].n] ?? null, brain: job.brain, feedback: job.feedback });
    job.ai = 'ok'; job.usage = sum(job.usage, r.usage); return r.items;
  } catch (e) { console.error('Разбор текста через Claude не удался:', e instanceof Error ? e.message : e); job.ai = 'failed'; return []; }
}

function finish(raw: (Omit<Finding, 'n'> & { rank: number })[], screens: Screen[], checks: Check[], job: Job, notes: string[]): Result {
  if (job.traffic?.error) notes.push(`${SERVICES[job.traffic.service]}: ${job.traffic.error}. The analysis was made without analytics.`);
  const sorted = raw.sort((a, b) => b.rank - a.rank || a.screen - b.screen || a.box.y - b.box.y);
  return { screens, findings: sorted.map(({ rank: _, ...f }, i) => ({ ...f, n: i + 1 })), checks, ready: ready(checks), ai: job.ai, notes, version: job.brain.version, usage: job.usage, ...(job.traffic && !job.traffic.error ? { traffic: job.traffic } : {}) };
}

async function shoot(live: Live, scan: Scan, items: Item[], n: number, job: Job, share = 0, input: RunInput['kind'] = 'landing') {
  const out: (Omit<Finding, 'n'> & { rank: number })[] = [];
  for (const { draft } of items) {
    const id = `s${n}-${out.length + 1}`, pic = await live.compare(draft, id); if (!pic) continue;
    const { targets, patch: _p, frame: _f, ...rest } = draft, facts = factsFor(draft.rule, job.profile, job.brain.facts), deep = input === 'quiz' ? null : depthOf(job.traffic?.pages[n]), key = draft.by === 'ai' ? aiKey(n, scan.els.find(e => e.id === targets[0])?.text ?? '') : `${draft.rule}@${n}`;
    if (deep !== null && pic.box.y > deep * scan.h) rest.evidence = [...rest.evidence, ['Position', 'below where people usually scroll']];
    out.push({ ...rest, ...(facts.length ? { facts } : {}), key, id, screen: n, status: 'new', where: place(scan, draft), ...pic, rank: LEVEL[draft.level] * (1 + 2 * share) + (draft.rule === 'overlay' ? .5 : 0) });
  }
  return out;
}

async function pages(live: Live, input: RunInput, job: Job): Promise<Result> {
  const screens: Screen[] = [], checks: Check[] = [], raw: Awaited<ReturnType<typeof shoot>> = [], notes: string[] = [], { profile, stage, brain: { tune } } = job;
  const worst = input.kind === 'funnel' ? worstStep(input.steps.map(s => s.visits)) : null; let prev: Ctx | null = null;
  for (const [n, s] of input.steps.entries()) {
    if (!s.url.trim()) { screens.push({ n, title: s.title || `Step ${n + 1}`, url: '', file: '', w: 0, h: 0, view: 0, visits: s.visits, role: 'step' }); prev = null; continue; }
    const label = input.kind === 'funnel' ? `Step ${n + 1} of ${input.steps.length}: ` : ''; const url = parseUrl(s.url).href;
    await stage(`${label}opening the page`); await live.open(url); const scan = await live.scan(), pic = await live.whole(`screen-${n}.webp`); await live.verify(scan);
    screens.push({ n, title: s.title || scan.title || url, url, ...pic, view: scan.view, visits: s.visits, role: 'step' });
    if (scan.h > 8000) notes.push(`The page “${s.title || scan.title}” is very long: we analyzed the first 8,000 pixels.`);
    await stage(`${label}looking for problems`);
    const c: Ctx = { scan, profile, device: input.device, page: pageOf(scan, n === 0), tune }, r = runRules(c), found = [...r.drafts]; checks.push(...r.checks.map(x => ({ ...x, at: n }))); await job.snap({ n, page: c.page, scan });
    if (prev && !tune.promise?.off) { const m = mismatch(prev, c); if (m && tune.promise?.level) m.level = tune.promise.level; checks.push({ rule: 'promise', name: 'Pages continue each other', weight: 2, ok: !m, at: n }); if (m && !found.some(f => f.rule === 'headline')) found.push(m); }
    if (aiReady() || job.bridge) await stage(job.bridge ? 'Comparing the ad with the page' : `${label}Claude is reading the text`);
    const [own, joined] = await Promise.all([aiReady() ? think([{ n, scan, image: live.image()! }], found.map(f => f.title), job) : [], job.bridge && n === 0 ? job.bridge([scan], found.map(f => f.title)) : []]), extra = joined.map(j => j.draft); found.splice(0, found.length, ...extra, ...without([...found, ...own.map(i => i.draft)], extra));
    await stage(`${label}drawing the fixes`);
    raw.push(...await shoot(live, scan, found.map(draft => ({ at: n, draft })), n, job, worst && worst.at === n ? worst.share : 0)); prev = c;
  }
  return finish(raw, screens, checks, job, notes);
}

const RESULT = /\b(your|you[’']re|we found|recommend\w*)\b.{0,40}\b(results?|plan|match|profile|score|type|ready|report)\b|\bresults?\b|ваш.{0,30}(результат|план|подбор|профиль)|результат|мы подобрали|tw[oó]j.{0,20}(wynik|plan)/i;

/** Экран с тарифами: цена за период или пробный период рядом с ценой. Дальше может быть списание, поэтому там останавливаемся. */
const PRICE = /(?:[$€£₽]\s?\d[\d.,]*|\d[\d.,]*\s?(?:[$€£₽]|zł|usd|eur|руб))/i, PERIOD = /^\s*(?:\/|per |a |for |every |в |за |na |za )\s*(?:\d+\s*)?(?:mo\b|month|day|week|wk\b|year|yr\b|мес|день|дня|дней|недел|год|dni|dzień|miesi|tydz|rok)/i, TERMS = /\btrial\b|cancel any ?time|\bbilled\b|auto.?renew|money.?back|пробн|отмен\S* в любо|автопродл|okres prób/i;
export const isOffer = (text: string) => PRICE.test(text) && (TERMS.test(text) || [...text.matchAll(new RegExp(PRICE, 'gi'))].filter(m => PERIOD.test(text.slice(m.index + m[0].length, m.index + m[0].length + 30))).length > 1);

/** Ждёт, пока на экране появится что нажать. Загрузку «собираем ваш план» пережидает, на спокойном экране без кнопок не задерживается. */
async function settle(live: Live) {
  const start = Date.now(); let was = '', since = start;
  while (Date.now() - start < 25_000) { const { act, text } = await live.ready(); if (text !== was) { was = text; since = Date.now(); } const calm = Date.now() - since; if (act ? calm >= 150 || Date.now() - start > 3000 : calm >= 2000) return; await live.page.waitForTimeout(100); }
}

/** Проходит квиз первым вариантом ответа. Контакты не заполняет и формы не отправляет. Экран без вопроса (отзывы, пояснение) не конец: идём дальше, пока есть кнопка вперёд. */
export async function walk(live: Live, url: string, visit: (s: Step, i: number) => Promise<void | false>, intro = false) {
  await live.open(url); const home = new URL(live.page.url()).origin; let asked = false, seen = '';
  for (let i = 0; i < MAX_STEPS; i++) {
    await settle(live);
    const scan = await live.scan(), options = await live.options(), next = await live.next(), inputs = scan.els.filter(e => e.role === 'input' && !e.fixed && !['radio', 'checkbox'].includes(e.type));
    const title = scan.els.find(e => e.role === 'h1' || e.role === 'heading')?.text ?? '';
    const role: Step['role'] = contactInputs(scan).length || secretInputs(scan).length ? 'contact' : i > 0 && (asked || intro) && isOffer(scan.text) ? 'offer' : (options.length > 1 && !(options.some(o => o.on) && !title.includes('?') && !scan.progress && next && !/^(skip|пропустить|pomiń)/i.test(next.text))) || inputs.length ? 'question' : next && (i === 0 || intro) ? 'start' : next && !(asked && RESULT.test(title)) ? 'info' : 'result';
    // Кнопка нажалась, но экран тот же: второй раз его не снимаем.
    const key = `${title}|${options.map(o => o.text).join()}|${options.length ? '' : scan.text.replace(/\d+/g, '')}`; if (key === seen) return; seen = key;
    asked ||= role === 'question';
    if (await visit({ scan, options, role }, i) === false) return;
    if (role === 'contact' || role === 'offer' || role === 'result' && !next) return;
    const before = await live.sign(), was = options.map(o => o.id).join(), moved = async (ms: number) => { for (const t = Date.now(); Date.now() - t < ms;) { await live.page.waitForTimeout(100); if (await live.sign() !== before) return true; } return false; };
    if (role === 'question' && options.length) await live.click(options[0].id); else for (const f of inputs) await live.fill(f.id, f.type === 'number' ? '30' : f.type === 'date' ? '1990-01-01' : 'test');
    if (role === 'question' && options.length && await moved(next ? 700 : 1500) && (await live.options()).map(o => o.id).join() !== was) { if (new URL(live.page.url()).origin !== home) return; continue; }
    const go = await live.next(); if (go) await live.click(go.id);
    if (!await moved(go ? 6000 : 3000) || new URL(live.page.url()).origin !== home) return;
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

async function quiz(live: Live, input: RunInput, job: Job): Promise<Result> {
  const { profile, stage, brain: { tune } } = job, url = parseUrl(input.steps[0].url).href, steps: Step[] = [], screens: Screen[] = [], items: Item[] = [], common: Check[] = [];
  await walk(live, url, async (s, i) => {
    await stage(`Going through the ${job.intro ? 'onboarding' : 'quiz'}: screen ${i + 1}`); steps.push(s); const pic = await live.whole(`screen-${i}.webp`); await live.verify(s.scan); await job.snap({ n: i, page: 'quiz', ...s }); const q = steps.filter(x => x.role === 'question').length;
    screens.push({ n: i, title: { start: i ? `Screen ${i + 1}` : 'Start', question: `Question ${q}`, info: `Screen ${i + 1}`, offer: 'Pricing', contact: job.intro ? 'Sign-up or payment' : 'Contacts', result: job.intro ? `Screen ${i + 1}` : 'Result' }[s.role], url, ...pic, view: s.scan.view, visits: null, role: s.role });
    const r = runRules({ scan: s.scan, profile, device: input.device, page: 'quiz', tune }, items.map(x => x.draft.rule)); r.drafts.forEach(draft => items.push({ at: i, draft }));
    for (const c of r.checks) { const old = common.find(x => x.rule === c.rule); if (old) old.ok &&= c.ok; else common.push(c); }
  }, job.intro);
  if (!job.intro && !steps.some(s => s.role === 'question')) throw new UserError('We found no questions on this page. Give a link straight to the first screen of the quiz');
  const r = steps.some(s => s.role === 'question') ? quizRules(steps, profile, job.intro ? { ...tune, 'quiz-contact': { ...tune['quiz-contact'], off: true } } : tune) : { drafts: [], checks: [], notes: [] };
  // В онбординге вход в конце это норма, а проверки написаны словами про квиз.
  if (job.intro) { const say = (t: string) => t.replace(/\bquiz\b/g, 'onboarding'); r.notes = []; r.checks.forEach(c => { c.name = say(c.name); }); r.drafts.forEach(({ draft: d }) => { d.title = say(d.title); d.why = say(d.why); }); }
  items.push(...r.drafts);
  const titles = items.map(x => x.draft.title), asks = aiReady() && !job.quiet; if (asks || job.bridge) await stage(job.bridge ? 'Comparing the ad with the first screens' : 'Claude is reading every screen');
  const [own, joined] = await Promise.all([asks ? think(await Promise.all(steps.map(async (s, n) => ({ n, scan: s.scan, image: await readFile(path.join(live.dir, `screen-${n}.webp`)) }))), titles, job) : [], job.bridge ? job.bridge(steps.map(s => s.scan), titles) : []]); items.push(...own);
  if (job.bridge) { items.splice(0, items.length, ...joined, ...items.filter(x => without([x.draft], joined.filter(j => j.at === x.at).map(j => j.draft)).length)); }
  const raw: Awaited<ReturnType<typeof shoot>> = [], last = Math.max(...items.map(x => x.at), 0), later: { at: number; to: number }[] = [];
  if (items.length) await walk(live, url, async (s, i) => {
    if (i > last + 1) return false; await stage(`Drawing the fixes: screen ${i + 1}`);
    const mine = items.filter(x => x.at === i).flatMap(x => { const draft = remap(x.draft, steps[i], s); return draft ? [{ ...x, draft }] : []; }); mine.forEach(x => { if (x.draft.skipTo !== undefined) later.push({ at: i, to: x.draft.skipTo }); }); raw.push(...await shoot(live, s.scan, mine, i, job, 0, 'quiz'));
    for (const w of later.filter(w => w.to === i)) for (const f of raw.filter(f => f.screen === w.at && f.skipTo === i)) f.after = await live.topOf(`${f.id}-b.webp`, f.before.h);
  }, job.intro);
  if (steps.length === MAX_STEPS) r.notes.push(`We analyzed the first ${MAX_STEPS} screens. The ones after them were not checked.`); else if (!job.intro && ['question', 'info'].includes(steps.at(-1)!.role)) r.notes.push(`We could not get past screen ${steps.length}, so the screens after it were not analyzed.`);
  if (job.intro && steps.at(-1)!.role === 'contact') r.notes.push(`We stopped at screen ${steps.length}: it asks for contact, login or payment details, and we never fill those in. The screens after it were not analyzed.`); else if (job.intro && steps.length < 2) r.notes.push('We could not go past the first screen, so only that screen was analyzed.');
  return finish(raw, screens, [...common, ...r.checks], job, r.notes);
}
