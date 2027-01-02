import { z } from 'zod';
import { can, type FactRow, type Me, type Next, type Perm, type Role, type SetRow, type TargetState, type VersionRow, type Views } from '../admin/shared';
import { INSTRUCTIONS, aiReady } from '../engine/ai';
import { trouble } from '../engine/claude';
import { NEED, kappa } from '../engine/learn';
import { targetsOf, type Target } from '../engine/replay';
import { ALL_RULES, LIMITS, ruleName } from '../engine/rules';
import { UserError } from '../engine/safety';
import type { Kind, Result } from '../engine/types';
import * as auth from './auth';
import { sql } from './db';
import { note } from './journal';
import { PLANS, type PlanId } from '../engine/plans';
import { usedPages } from './products';
import { retryRun } from './runs';
import * as tr from './training';

const iso = (d: string | Date) => new Date(d).toISOString(), DAY = 86_400_000;
const count = async (q: string, p: unknown[] = []) => Number((await sql<{ n: number }>(q, p))[0]?.n ?? 0);

// ---------- Что показать ----------
async function setsList(): Promise<SetRow[]> {
  const r = await sql<{ id: number; total: number; sites: number; author: string; created_at: Date; left: number }>('select s.*, (select count(*)::int from set_items i join examples e on e.id=i.example_id where i.set_id=s.id and not e.excluded) as left from sets s order by id desc limit 50');
  return r.map(s => ({ id: s.id, total: s.total, sites: s.sites, author: s.author, at: iso(s.created_at), gone: s.total - s.left }));
}
async function tally() {
  const r = await sql<{ split: string; n: number; sites: number; medium: number }>("select s.split, count(*)::int as n, count(distinct e.site)::int as sites, count(*) filter (where e.trust='medium')::int as medium from examples e join sites s on s.host=e.site where not e.excluded group by s.split");
  const of = (k: string) => r.find(x => x.split === k) ?? { n: 0, sites: 0, medium: 0 }; return { train: of('train').n, trainSites: of('train').sites, exam: of('exam').n, examSites: of('exam').sites, medium: of('train').medium + of('exam').medium };
}

type QRow = { id: string; kind: Kind; steps: { url: string }[]; country: string; result: Result };
type QItem = Views['queue']['items'][number] & { rank: number; rule: string };
/** Очередь проверки. Чужих оценок здесь нет: видно только, почему совет стоит посмотреть первым. */
async function queue(me: Me) {
  const runs = await sql<QRow>(`select id, kind, steps, coalesce(profile->>'country','') as country, result from runs where state='done' and not demo and kind not in ('creative','path') and ${tr.OPEN} order by created_at desc limit 300`), solo = await tr.reviewers() < 2;
  const all = await sql<tr.ReviewRow>('select * from reviews order by id'), by = new Map<string, tr.ReviewRow[]>(); for (const r of all) { const k = `${r.run_id} ${r.key}`; by.set(k, [...by.get(k) ?? [], r]); }
  const said = new Map((await sql<{ run_id: string; finding_id: string; status: string; reason: string | null }>('select distinct on (run_id, finding_id) run_id, finding_id, status, reason from decisions order by run_id, finding_id, id desc')).map(d => [`${d.run_id} ${d.finding_id}`, d]));
  const land = new Map((await sql<{ country: string; n: number }>('select country, count(*)::int as n from examples where not excluded group by country')).map(c => [c.country, c.n])), perRule = new Map<string, number>(); for (const r of all) { const k = r.key.split('@')[0]; perRule.set(k, (perRule.get(k) ?? 0) + 1); }
  const items: QItem[] = []; let later = 0;
  for (const r of runs) for (const t of tr.reviewTargets(r.id, r.result)) {
    const marks = by.get(`${r.id} ${t.key}`) ?? [], v = tr.verdictOf(marks, solo), mine = marks.filter(m => m.member_id === me.id).at(-1); if (v.state === 'done') continue;
    if (mine && !solo) continue; if (mine && Date.now() - +new Date(mine.at) < NEED.gapHours * 3_600_000) { later++; continue; }
    const d = t.finding && said.get(`${r.id} ${t.finding.id}`), few = (land.get(r.country) ?? 0) < 10, rare = (perRule.get(t.rule) ?? 0) < 5;
    const [rank, why] = v.state === 'dispute' ? [0, 'Мнения разошлись, нужен ещё один взгляд'] : d?.status === 'dismissed' && ['The analysis is wrong', 'Ошибка анализа'].includes(d.reason ?? '') ? [1, 'Клиент отметил ошибку'] : v.state === 'second' ? [2, mine ? 'Оцените ещё раз, не вспоминая прошлый ответ' : 'Нужно второе мнение'] : d?.status === 'dismissed' ? [3, 'Клиент отклонил совет'] : few && r.country ? [4, `Мало примеров: ${r.country}`] : rare ? [5, 'Мало оценок по этой проверке'] : [6, 'По порядку'];
    items.push({ run: r.id, key: t.key, rule: t.rule, name: t.name, state: t.state, where: [tr.siteOf(r.steps[t.screen ?? 0]?.url || r.steps.find(s => s.url)!.url), r.country].filter(Boolean).join(', '), why: String(why), rank: Number(rank) });
  }
  items.sort((a, b) => a.rank - b.rank);
  const pairs = [...by.values()].flatMap((m): [boolean, boolean][] => { const other = m.find(x => x.member_id !== m[0].member_id); return other ? [[m[0].expected, other.expected]] : []; });
  return { items, later, solo, mine: all.filter(r => r.member_id === me.id).length, pairs: pairs.length, kappa: pairs.length >= NEED.pairs ? kappa(pairs) : null };
}

async function versionsList(me: Me): Promise<VersionRow[]> {
  const rows = await sql<tr.VersionDb>('select * from versions order by n desc limit 50'), sets = await setsList(), liveN = rows.find(v => v.state === 'live')?.n ?? 0, base = rows.find(v => v.n === liveN);
  return Promise.all(rows.map(async (v): Promise<VersionRow> => {
    const exam = await tr.lastExam(v.n, liveN), a = await tr.approval(v.n, me, exam), t = await tr.trialOf(v), set = sets.find(s => s.id === v.set_id) ?? null, open = v.state === 'draft' || v.state === 'trial';
    return { n: v.n, parent: v.parent, state: v.state, note: v.note, author: v.author, at: iso(v.created_at), liveAt: v.live_at && iso(v.live_at), set, changes: v.changes, samples: v.config.samples.length, newText: !!base && tr.aiChanged(v.config, base.config), exam, trial: t, tainted: set?.gone ?? 0,
      approvals: a.all.map(x => ({ name: x.name, at: iso(x.at) })), approve: open ? a.can : { ok: false, text: '' }, release: open ? await tr.releaseGates(v, exam) : [] };
  }));
}

/** Один следующий шаг: что сделать, чтобы платформа стала точнее. */
async function nextStep(me: Me): Promise<Next> {
  const c = await tr.anyConsent(), t = await tally(), q = can(me.role, 'review') ? await queue(me) : null, vs = await versionsList(me), sets = await setsList(), active = vs.find(v => v.state === 'trial') ?? vs.find(v => v.state === 'draft' && v.parent === vs.find(x => x.state === 'live')?.n), missing = t.train < NEED.set || t.trainSites < NEED.setSites;
  const to = active && `/admin/version-${active.n}`;
  if (!c) return { title: 'Разрешите использовать анализы', text: 'Пока согласия нет, оценки видны только в проверке качества и ничему не учат. Согласие включают в кабинете.', button: 'Данные и согласия', to: '/privacy' };
  if (active?.release.every(r => r.ok) && can(me.role, 'approve')) return { title: `Выпустите версию ${active.n}`, text: 'Экзамен сдан, пробный запуск прошёл, одобрения собраны.', button: 'Открыть версию', to };
  if (active?.state === 'trial') return { title: `Версия ${active.n} на пробном запуске`, text: active.approve.ok ? 'Она считает рядом с рабочей. Пока можно посмотреть результат и одобрить.' : 'Она считает рядом с рабочей, клиенты её пока не видят.', button: 'Открыть версию', to };
  if (active?.exam?.passed) return { title: `Запустите версию ${active.n} на пробу`, text: 'Экзамен сдан. Теперь версия неделю поработает рядом с рабочей.', button: 'Открыть версию', to };
  if (active && !active.exam) return t.exam >= NEED.tasks && t.examSites >= NEED.sites ? { title: `Проведите экзамен версии ${active.n}`, text: 'Обе версии ответят на одни и те же закрытые задачи.', button: 'Открыть версию', to } : { title: 'Соберите задачи для экзамена', text: `Для экзамена нужно ${NEED.tasks} задач с ${NEED.sites} сайтов. Сейчас ${t.exam} с ${t.examSites}.`, button: 'Проверять советы', to: '/admin/review' };
  if (sets[0] && !vs.some(v => v.set?.id === sets[0].id)) return { title: 'Соберите версию', text: `Набор ${sets[0].id} готов. Платформа сама подберёт пороги проверок по примерам.`, button: 'К версиям', to: '/admin/versions' };
  if (!missing && (!sets[0] || t.train - (sets[0].total - sets[0].gone) >= 10)) return { title: 'Соберите набор', text: `Накопилось ${t.train} проверенных примеров с ${t.trainSites} сайтов.`, button: 'К дообучению', to: '/admin/training' };
  if (q && !q.items.length) return { title: 'Сделайте ещё анализы', text: q.later ? `Всё проверено. Ещё ${q.later} советов можно подтвердить через сутки.` : 'Проверять пока нечего. Чем больше разных сайтов, тем надёжнее обучение. Учебные разборы не считаются.', button: 'Новый анализ', to: '/new' };
  return { title: 'Проверяйте советы', text: missing ? `Для первого набора нужно ${NEED.set} примеров с ${NEED.setSites} сайтов. Сейчас ${t.train} с ${t.trainSites}.` : 'Новые примеры сделают следующую версию точнее.', button: 'Начать проверку', to: '/admin/review' };
}

type V = { [K in keyof Views]?: { perm?: Perm; get: (me: Me, p: URLSearchParams) => Promise<Views[K]> } };
const VIEWS: V = {
  overview: { get: async me => {
    const since = new Date(Date.now() - 7 * DAY), before = new Date(Date.now() - 14 * DAY), month = new Date(); month.setUTCDate(1); month.setUTCHours(0, 0, 0, 0);
    const part = async (from: Date, to: Date) => (await sql<{ n: number; good: number; bad: number }>("select count(*)::int as n, count(*) filter (where grade in ('right','inexact'))::int as good, count(*) filter (where grade='invented')::int as bad from reviews r where at >= $1 and at < $2 and grade <> 'missed' and key in (select x->>'key' from runs, jsonb_array_elements(result->'findings') x where runs.id=r.run_id)", [from, to]))[0];
    const now = await part(since, new Date(Date.now() + DAY)), was = await part(before, since), [r] = await sql<{ n: number; failed: number }>("select count(*)::int as n, count(*) filter (where state='failed')::int as failed from runs where created_at >= $1", [since]), usd = Number((await sql<{ n: number }>('select coalesce(sum(usd),0)::float8 as n from usage where at >= $1', [month]))[0].n), budget = Number(process.env.AI_BUDGET_USD) || null;
    const rows = await sql<{ day: string; done: number; failed: number }>("select to_char(created_at at time zone 'UTC','YYYY-MM-DD') as day, count(*) filter (where state='done')::int as done, count(*) filter (where state='failed')::int as failed from runs where created_at >= $1 group by 1", [before]), days = Array.from({ length: 14 }, (_, i) => { const day = new Date(Date.now() - (13 - i) * DAY).toISOString().slice(0, 10); return rows.find(x => x.day === day) ?? { day, done: 0, failed: 0 }; });
    const share = (p: { n: number; good: number }) => p.n ? p.good / p.n * 100 : null, alerts: Views['overview']['alerts'] = [], q = can(me.role, 'review') ? await queue(me) : null, vs = await sql<tr.VersionDb>("select * from versions where state in ('live','trial')"), old = await count("select count(*)::int as n from facts where state='approved' and valid_until < current_date"), tainted = (await versionsList(me)).filter(v => v.tainted && v.state !== 'old' && v.state !== 'rejected');
    if (r.n >= 10 && r.failed / r.n > .05) alerts.push({ text: `Не удалось ${r.failed} из ${r.n} анализов за неделю`, to: '/admin/runs' });
    if (now.bad) alerts.push({ text: `Эксперты нашли выдумки в советах: ${now.bad}`, to: can(me.role, 'examples') ? '/admin/training' : '/admin/overview' });
    if (now.n >= 20 && was.n >= 20 && share(was)! - share(now)! >= 10) alerts.push({ text: `Полезность советов упала с ${Math.round(share(was)!)}% до ${Math.round(share(now)!)}%`, to: '/admin/versions' });
    const bad = trouble(); if (bad) alerts.unshift({ text: `Claude не отвечает: ${bad.text}`, to: '/admin/runs' });
    if (budget && usd > budget) alerts.push({ text: `Расход на Claude $${usd.toFixed(2)} выше предела $${budget}`, to: '/admin/runs' });
    if (q?.kappa != null && q.kappa < .6) alerts.push({ text: `Эксперты часто расходятся (согласие ${q.kappa.toFixed(2)}, нужно от 0,60). Договоритесь о правилах оценки`, to: '/admin/review' });
    if (old && can(me.role, 'facts')) alerts.push({ text: `Просроченных фактов в базе знаний: ${old}`, to: '/admin/facts' });
    for (const v of tainted) alerts.push({ text: `Версия ${v.n} училась на примерах, которых больше нет: ${v.tainted}`, to: `/admin/version-${v.n}` });
    return { alerts, next: await nextStep(me), stats: { runs: r.n, failed: r.failed, useful: share(now), graded: now.n, usd, budget }, days, live: vs.find(v => v.state === 'live')!.n, trial: vs.find(v => v.state === 'trial')?.n ?? null };
  } },
  runs: { get: async me => {
    const rows = await sql<{ id: string; open: boolean | null; kind: Kind; title: string; state: string; stage: string; error: string | null; version: number | null; demo: boolean; created_at: Date; usd: string | null; sec: number | null; found: number; graded: number }>(`select id, ${tr.OPEN} as open, kind, title, state, stage, error, version, demo, created_at, result->'usage'->>'usd' as usd, extract(epoch from finished_at - created_at)::float8 as sec, coalesce(jsonb_array_length(result->'findings'),0)::int as found, (select count(distinct key)::int from reviews where run_id=runs.id) as graded from runs order by created_at desc limit 200`), open = can(me.role, 'data');
    return rows.map(r => ({ id: r.id, kind: r.kind, title: open && r.open ? r.title : null, state: r.state, stage: r.stage, error: r.error, version: r.version, usd: r.usd === null ? null : Number(r.usd), seconds: r.sec, createdAt: iso(r.created_at), demo: r.demo, findings: r.found, graded: r.graded }));
  } },
  queue: { perm: 'review', get: async me => { const q = await queue(me); return { ...q, left: q.items.length, items: q.items.slice(0, 50).map(({ rank: _, rule: _r, ...i }) => i) }; } },
  task: { perm: 'review', get: async (me, p) => {
    const id = p.get('run') ?? '', key = p.get('key') ?? '', q = await queue(me), at = q.items.findIndex(i => i.run === id && i.key === key), i = q.items[at], r = await tr.runRow(id), t: Target | undefined = i && targetsOf(r.result).find(t => t.key === key); if (!i || !t) throw new UserError('Этот совет уже проверен. Откройте следующий из очереди');
    const next = q.items[at + 1] ?? q.items.find((_, k) => k !== at);
    return { run: { id, title: r.title, kind: r.kind, device: r.device, profile: r.profile, screens: r.result.screens }, key, rule: ruleName(t.rule), state: t.state as TargetState, name: t.name, screen: t.screen, finding: t.finding && { ...t.finding, status: 'new' }, why: i.why, next: next ? { run: next.run, key: next.key } : null, left: q.items.length };
  } },
  training: { perm: 'examples', get: async me => {
    const c = await tr.anyConsent(), t = await tally(), sets = await setsList(), graded = await count('select count(*)::int as n from (select distinct run_id, key from reviews) x'), made = await count('select count(*)::int as n from examples'), [last] = sets;
    return { consent: c, graded, ...t, waiting: Math.max(0, graded - made), lastSet: last ?? null, fresh: last ? await count("select count(*)::int as n from examples e join sites s on s.host=e.site where s.split='train' and not e.excluded and e.id not in (select example_id from set_items where set_id=$1)", [last.id]) : t.train, next: await nextStep(me), live: (await tr.live()).n, ai: aiReady() };
  } },
  // Экзаменационные примеры не показываем никому: иначе под них начнут подгонять инструкции.
  examples: { perm: 'examples', get: async () => {
    const r = await sql<{ id: number; run_id: string; site: string; country: string; niche: string; rule: string; expected: boolean; advice: { title: string; advice: string }; fix: string | null; trust: 'high' | 'medium'; excluded: boolean; at: Date }>("select e.* from examples e join sites s on s.host=e.site where s.split='train' order by e.id desc limit 300"), t = await tally();
    return { items: r.map(e => ({ id: e.id, run: e.run_id, site: e.site, country: e.country, niche: e.niche, name: ruleName(e.rule), expected: e.expected, advice: e.advice.title, fix: e.fix, trust: e.trust, excluded: e.excluded, at: iso(e.at) })), exam: t.exam, examSites: t.examSites, excluded: await count('select count(*)::int as n from examples where excluded') };
  } },
  versions: { perm: 'examples', get: async me => { const cfg = (await tr.live()).config; return { items: await versionsList(me), rules: ALL_RULES.map(r => ({ id: r.id, name: r.name, ...(LIMITS[r.id] ? { unit: LIMITS[r.id].unit, value: LIMITS[r.id].value, min: LIMITS[r.id].min, max: LIMITS[r.id].max, step: LIMITS[r.id].step } : {}), live: cfg.tune[r.id]?.limit })), instructions: cfg.instructions || INSTRUCTIONS, running: tr.examRunning(), sets: await setsList(), ai: aiReady() }; } },
  facts: { get: async me => {
    const r = await sql<{ id: number; rule: string; text: string; country: string; language: string; niche: string; source_name: string; source_url: string; until: string; state: FactRow['state']; author: string; author_id: number; expired: boolean }>("select f.*, valid_until::text as until, valid_until < current_date as expired, m.name as author from facts f join members m on m.id=f.author_id where state <> 'archived' order by f.id desc limit 300");
    return { items: r.map(f => ({ id: f.id, rule: f.rule, ruleName: ruleName(f.rule), text: f.text, country: f.country, language: f.language, niche: f.niche, sourceName: f.source_name, sourceUrl: f.source_url, validUntil: f.until, state: f.state, author: f.author, expired: f.expired, own: f.author_id === me.id })), rules: ALL_RULES.map(r => ({ id: r.id, name: r.name })) };
  } },
  consents: { perm: 'consents', get: () => consents() },
  journal: { perm: 'journal', get: async (_, p) => { const q = `%${(p.get('q') ?? '').slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`; return (await sql<{ id: number; at: Date; who: string; role: string; action: string; detail: string }>('select * from journal where who ilike $1 or action ilike $1 or detail ilike $1 order by id desc limit 200', [q])).map(j => ({ ...j, at: iso(j.at) })); } },
  // Только почта, тариф и расход. Содержимое анализов здесь не показываем.
  clients: { perm: 'team', get: async () => Promise.all((await sql<{ id: number; email: string; plan: PlanId; products: number; runs: number; created_at: Date; last_at: Date }>('select a.*, (select count(*)::int from projects where account_id=a.id) as products, (select count(*)::int from runs where project_id in (select id from projects where account_id=a.id) and not demo) as runs from accounts a order by last_at desc limit 300')).map(async a => ({ id: a.id, email: a.email, plan: a.plan, products: a.products, used: await usedPages(a.id, PLANS[a.plan].once), runs: a.runs, createdAt: iso(a.created_at), lastAt: iso(a.last_at) }))) },
  feedback: { perm: 'team', get: async () => (await sql<{ id: number; email: string; plan: PlanId; want: string; improve: string; created_at: Date }>('select f.*, a.email, a.plan from feedback f join accounts a on a.id=f.account_id order by f.id desc limit 300')).map(f => ({ id: f.id, email: f.email, plan: f.plan, want: f.want, improve: f.improve, at: iso(f.created_at) })) },
  team: { perm: 'team', get: async me => (await sql<{ id: number; login: string; name: string; role: Role; active: boolean; totp_on: boolean; temporary: boolean; created_at: Date }>('select * from members order by id')).map(m => ({ id: m.id, login: m.login, name: m.name, role: m.role, active: m.active, totp: m.totp_on, temporary: m.temporary, createdAt: iso(m.created_at), self: m.id === me.id })) }
};
/** Без номера кабинета показывает всю платформу: это нужно админке. */
export async function consents(p: string | null = null): Promise<Views['consents']> {
  const h = await sql<{ allowed: boolean; at: Date }>('select allowed, at from consents where $1::text is null or project_id=$1 order by id desc limit 50', [p]), mine = "run_id in (select id from runs where $1::text is null or project_id=$1)";
  return { allowed: p === null ? await tr.anyConsent() : !!h[0]?.allowed, at: h[0] ? iso(h[0].at) : null, history: h.map(x => ({ allowed: x.allowed, at: iso(x.at) })), examples: await count(`select count(*)::int as n from examples where ${mine}`, [p]), excluded: await count(`select count(*)::int as n from examples where excluded and ${mine}`, [p]), versions: (await sql<{ n: number }>(`select distinct v.n from versions v join set_items i on i.set_id=v.set_id join examples e on e.id=i.example_id where ${mine} order by v.n`, [p])).map(v => v.n) };
}
export async function view(name: string, token: string | undefined, p: URLSearchParams): Promise<unknown> {
  if (name === 'me') return auth.status(token); const v = Object.hasOwn(VIEWS, name) ? VIEWS[name as keyof Views] : undefined; if (!v) return null;
  return v.get(await auth.guard(token, v.perm), p);
}

// ---------- Что сделать ----------
const text = (max: number, min = 0) => z.string().trim().min(min).max(max), id = z.number().int().positive(), role = z.enum(['owner', 'admin', 'expert', 'engineer', 'support']), login = text(60, 2).toLowerCase(), pass = z.string().min(1).max(200), code = text(12).default('');
type Out = { token?: string | null; data?: unknown };
const act = <S extends z.ZodType>(perm: Perm | undefined, schema: S, run: (me: Me, b: z.infer<S>, token: string) => Promise<unknown>, early = false) => async (token: string | undefined, body: unknown): Promise<Out> => { const me = await auth.guard(token, perm, early); return { data: await run(me, schema.parse(body), token!) }; };
const n = z.object({ n: id }), one = z.object({ id }), none = z.object({});
const ACTIONS: Record<string, (token: string | undefined, body: unknown) => Promise<Out>> = {
  setup: async (_, b) => ({ token: await auth.setup(z.object({ login, name: text(80, 1), password: pass, code }).parse(b)) }),
  login: async (_, b) => { const r = await auth.login(z.object({ login: text(60), password: pass, code }).parse(b)); return 'token' in r ? { token: r.token } : { data: r }; },
  logout: async t => { await auth.logout(t); return { token: null }; },
  password: act(undefined, z.object({ was: pass, now: pass }), (me, b, t) => auth.changePassword(me, b.was, b.now, t), true),
  'totp-start': act(undefined, none, me => auth.totpStart(me), true), 'totp-on': act(undefined, z.object({ code: text(12) }), (me, b) => auth.totpOn(me, b.code), true), 'totp-off': act(undefined, z.object({ password: pass }), (me, b) => auth.totpOff(me, b.password)),
  retry: act('retry', z.object({ run: text(40) }), async (me, b) => { const [own] = await sql<{ project_id: string }>('select project_id from runs where id=$1', [b.run]), next = own && await retryRun(b.run, own.project_id); if (!next) throw new UserError('Этот анализ сейчас нельзя запустить заново'); await note(me, 'Анализ запущен заново', next); return { id: next }; }),
  grade: act('review', z.object({ run: text(40), key: text(120), grade: z.enum(['right', 'inexact', 'wrong', 'useless', 'invented', 'missed']), reason: text(200).nullable().default(null), fix: text(600).nullable().default(null) }), (me, b) => tr.grade(me, b)),
  collect: act('build', none, me => tr.collect(me)),
  build: act('build', z.object({ set: id.nullable().default(null), instructions: text(6000, 20).nullable().default(null), hand: z.array(z.object({ rule: z.enum(ALL_RULES.map(r => r.id) as [string, ...string[]]), limit: z.number().optional(), off: z.boolean().optional() })).max(40).default([]) }), (me, b) => tr.build(me, b)),
  // Экзамен по правилам идёт секунды. С Claude это минуты, поэтому ответа не ждём: ход виден на странице версий.
  exam: act('build', n, async (me, b) => { const job = tr.exam(me, b.n), quick = await Promise.race([job, new Promise<null>(f => setTimeout(f, 20_000, null))]); if (!quick) job.catch(e => note(me, 'Экзамен прервался', `Версия ${b.n}: ${e instanceof UserError ? e.message : 'внутренняя ошибка, подробности в журнале сервера'}`).then(() => console.error(e))); return quick; }),
  trial: act('build', n, (me, b) => tr.trial(me, b.n)), reject: act('build', n, (me, b) => tr.reject(me, b.n)), approve: act('approve', n, (me, b) => tr.approve(me, b.n)), release: act('approve', n, (me, b) => tr.release(me, b.n)), rollback: act('rollback', n, (me, b) => tr.rollback(me, b.n)),
  'fact-add': act('facts', z.object({ rule: z.enum(ALL_RULES.map(r => r.id) as [string, ...string[]]), text: text(400, 5), country: text(80).default(''), language: text(60).default(''), niche: text(80).default(''), sourceName: text(160, 2), sourceUrl: z.url({ protocol: /^https?$/ }).max(600), validUntil: z.iso.date() }), async (me, b) => {
    if (b.validUntil <= new Date().toISOString().slice(0, 10)) throw new UserError('Срок годности должен быть в будущем');
    await sql('insert into facts(rule,text,country,language,niche,source_name,source_url,valid_until,author_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [b.rule, b.text, b.country, b.language, b.niche, b.sourceName, b.sourceUrl, b.validUntil, me.id]); await note(me, 'Добавлен факт', b.text);
  }),
  'fact-approve': act('facts', one, async (me, b) => {
    const [f] = await sql<{ author_id: number; text: string }>("select * from facts where id=$1 and state='draft' and valid_until >= current_date", [b.id]); if (!f) throw new UserError('Такого черновика нет или он просрочен');
    if (f.author_id === me.id && await count("select count(*)::int as n from members where active and role in ('owner','expert')") > 1) throw new UserError('Свой факт утверждает другой человек');
    await sql("update facts set state='approved', approved_by=$2 where id=$1", [b.id, me.id]); await note(me, 'Утверждён факт', f.text);
  }),
  'fact-archive': act('facts', one, async (me, b) => { const [f] = await sql<{ text: string }>("update facts set state='archived' where id=$1 returning text", [b.id]); if (!f) throw new UserError('Факт не найден'); await note(me, 'Факт убран', f.text); }),
  'client-plan': act('team', z.object({ id, plan: z.enum(['free', 'starter', 'pro', 'elite']) }), async (me, b) => { const [a] = await sql<{ email: string }>('update accounts set plan=$2 where id=$1 returning email', [b.id, b.plan]); if (!a) throw new UserError('Клиент не найден'); await note(me, 'Изменён тариф клиента', `№${b.id}: ${PLANS[b.plan].name}`); }),
  'member-add': act('team', z.object({ login, name: text(80, 1), role }), (me, b) => auth.addMember(me, b)), 'member-set': act('team', z.object({ id, role, active: z.boolean() }), (me, b) => auth.setMember(me, b.id, b)), 'member-reset': act('team', one, (me, b) => auth.resetMember(me, b.id))
};
export async function action(name: string, token: string | undefined, body: unknown): Promise<Out | null> { return Object.hasOwn(ACTIONS, name) ? ACTIONS[name](token, body) : null; }
