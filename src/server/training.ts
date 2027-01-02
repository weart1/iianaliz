import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { GRADES, REASONS, type Config, type ExamRow, type Grade, type Me, type Role, CAN } from '../admin/shared';
import { sectionOf, type Feedback } from '../engine/claude';
import { advise, aiReady, INSTRUCTIONS, type Answer, type Ask } from '../engine/ai';
import type { Brain, Fact, Tune } from '../engine/brain';
import { NEED, answers, compare, gates, learn, verdict, type AiPart, type Change, type Example, type Gate, type Pages } from '../engine/learn';
import { aiKey, clean, replay, targetsOf, type Snap, type Target } from '../engine/replay';
import { LIMITS, ruleName } from '../engine/rules';
import { UserError } from '../engine/safety';
import type { Kind, Profile, Result, Run } from '../engine/types';
import { DATA, sql, tx } from './db';
import { note } from './journal';

export const PROJECT = 'main', SHOTS = path.join(DATA, 'shots');
export type RunRow = { id: string; project_id: string; kind: Kind; device: Run['device']; title: string; steps: Run['steps']; profile: Profile; demo: boolean; result: Result; created_at: string | Date };

// ---------- Версия, которая работает сейчас ----------
export type VersionDb = { n: number; parent: number | null; set_id: number | null; config: Config; changes: Change[]; note: string; state: 'draft' | 'trial' | 'live' | 'old' | 'rejected'; author: string; created_at: string | Date; trial_at: string | Date | null; live_at: string | Date | null };
export const version = async (n: number) => { const [v] = await sql<VersionDb>('select * from versions where n=$1', [n]); if (!v) throw new UserError('Такой версии нет'); return v; };
export const live = async () => (await sql<VersionDb>("select * from versions where state='live'"))[0];
export async function facts(): Promise<Fact[]> {
  const rows = await sql<{ rule: string; text: string; country: string; language: string; niche: string; source_name: string; source_url: string }>("select * from facts where state='approved' and valid_until >= current_date order by id desc");
  return rows.map(f => ({ rule: f.rule, text: f.text, country: f.country, language: f.language, niche: f.niche, source: { name: f.source_name, url: f.source_url } }));
}
const brainOf = (v: Pick<VersionDb, 'n' | 'config'>, f: Fact[]): Brain => ({ version: v.n, ...v.config, facts: f });
export const liveBrain = async () => brainOf(await live(), await facts());

// ---------- Согласие ----------
export async function consent(p = PROJECT) { const [c] = await sql<{ id: number; allowed: boolean; at: string | Date }>('select * from consents where project_id=$1 order by id desc limit 1', [p]); return c ?? null; }
/** Разрешил ли обучение хоть один кабинет. */
export const anyConsent = async () => (await sql('select 1 from (select distinct on (project_id) allowed from consents order by project_id, id desc) c where allowed limit 1')).length > 0;
/** Какие анализы видит команда: основной кабинет и клиенты, которые дали согласие. */
export const OPEN = `(project_id in (select id from projects where account_id is null) or (select allowed from consents c where c.project_id=runs.project_id order by c.id desc limit 1))`;
export const seen = async (run: string) => (await sql(`select 1 from runs where id=$1 and ${OPEN}`, [run])).length > 0;
/** Отказ сразу исключает все примеры. Новое согласие возвращает их и подхватывает уже готовые оценки. */
export async function setConsent(allowed: boolean, p = PROJECT) {
  if ((await consent(p))?.allowed === allowed) return;
  await tx(async q => { await q('insert into consents(project_id,allowed) values ($1,$2)', [p, allowed]); await q('update examples set excluded=$1 where run_id in (select id from runs where project_id=$2)', [!allowed, p]); });
  await note(null, allowed ? 'Согласие на дообучение дано' : 'Согласие на дообучение отозвано');
  if (allowed) for (const r of await sql<{ run_id: string; key: string }>('select distinct run_id, key from reviews where run_id in (select id from runs where project_id=$1)', [p])) await settle(r.run_id, r.key);
}

// ---------- Оценки и примеры ----------
const SHARED = /(^|\.)(tilda\.ws|github\.io|gitlab\.io|vercel\.app|netlify\.app|pages\.dev|web\.app|myshopify\.com|wixsite\.com|webflow\.io|framer\.website|notion\.site|typeform\.com|marquiz\.ru|google\.com|blogspot\.com)$/, SECOND = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac']);
/** Один владелец это один сайт: поддомены складываем вместе, а сайты на общих конструкторах различаем. */
export function siteOf(url: string) {
  const h = new URL(url).hostname.replace(/^www\./, ''), p = h.split('.'); if (SHARED.test(h) || p.length < 3) return h;
  return p.slice(p.at(-1)!.length === 2 && SECOND.has(p.at(-2)!) ? -3 : -2).join('.');
}
export type ReviewRow = { run_id: string; key: string; member_id: number; grade: Grade; expected: boolean; fix: string | null; reason: string | null; at: string | Date };
export const reviewers = async () => Number((await sql<{ n: number }>('select count(*)::int as n from members where active and role = any($1)', [CAN.review]))[0].n);
export const verdictOf = (r: ReviewRow[], solo: boolean) => verdict(r.map(x => ({ member: x.member_id, expected: x.expected, at: +new Date(x.at) })), solo);
export const runRow = async (id: string) => (await sql<RunRow>("select * from runs where id=$1 and state='done'", [id]))[0];

async function place(host: string) {
  const [s] = await sql<{ split: string }>('select split from sites where host=$1', [host]); if (s) return;
  const [c] = await sql<{ train: number; exam: number }>("select count(*) filter (where split='train')::int as train, count(*) filter (where split='exam')::int as exam from sites");
  const exam = c.exam < NEED.sites ? c.exam < c.train : (c.exam + c.train) % 4 === 3;
  await sql('insert into sites(host,split) values ($1,$2) on conflict do nothing', [host, exam ? 'exam' : 'train']);
}
/** Если люди сошлись во мнении и согласие действует, оценка становится примером. */
async function settle(run: string, key: string) {
  const r = await runRow(run); if (!r || r.demo) return false; const c = await consent(r.project_id); if (!c?.allowed) return false;
  const all = await sql<ReviewRow>('select * from reviews where run_id=$1 and key=$2 order by id', [run, key]), v = verdictOf(all, await reviewers() < 2), t = targetsOf(r.result).find(t => t.key === key); if (v.state !== 'done' || !t) return false;
  const url = r.steps[t.screen ?? 0]?.url || r.steps.find(s => s.url)!.url, site = siteOf(url), f = t.finding, fix = all.filter(x => x.expected === v.expected && x.fix).at(-1)?.fix ?? null; await place(site);
  await sql(`insert into examples(run_id,key,rule,expected,fix,advice,trust,site,country,niche,consent_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    on conflict (run_id,key) do update set expected=excluded.expected, fix=excluded.fix, trust=excluded.trust, consent_id=excluded.consent_id`, [run, key, t.rule, v.expected, fix, JSON.stringify({ title: t.name, was: f?.remove ?? '', advice: f?.replace ?? '' }), v.trust, site, r.profile.country ?? '', r.profile.product ?? '', c.id]);
  return true;
}
export async function grade(me: Me, b: { run: string; key: string; grade: Grade; reason: string | null; fix: string | null }) {
  const r = await runRow(b.run), t = r && !r.demo && r.kind !== 'creative' && r.kind !== 'path' && targetsOf(r.result).find(t => t.key === b.key); if (!t || !await seen(r.id)) throw new UserError('Этот совет уже не найти: разбор удалён, запущен заново или клиент отозвал согласие');
  if (!GRADES[t.state].some(g => g[0] === b.grade)) throw new UserError('Такая оценка здесь не подходит');
  const fix = b.fix?.trim() || null, reason = b.grade === 'right' ? null : b.reason; if (b.grade !== 'right' && !REASONS[b.grade].includes(reason ?? '')) throw new UserError('Выберите причину'); if (b.grade === 'inexact' && !fix) throw new UserError('Напишите, как должно быть');
  const all = await sql<ReviewRow>('select * from reviews where run_id=$1 and key=$2 order by id', [b.run, b.key]), mine = all.filter(x => x.member_id === me.id).at(-1), solo = await reviewers() < 2;
  if (mine && !(solo && Date.now() - +new Date(mine.at) >= NEED.gapHours * 3_600_000)) throw new UserError(solo ? 'Оценить ещё раз можно через сутки' : 'Вы уже оценили этот совет');
  if (verdictOf(all, solo).state === 'done') throw new UserError('По этому совету уже есть решение');
  const expected = t.state === 'passed' ? b.grade === 'missed' : b.grade === 'right' || b.grade === 'inexact';
  await sql('insert into reviews(run_id,key,member_id,grade,expected,reason,fix) values ($1,$2,$3,$4,$5,$6,$7)', [b.run, b.key, me.id, b.grade, expected, reason, fix]); return { example: await settle(b.run, b.key) };
}
/** Из пройденных проверок берём три на разбор: иначе очередь станет бесконечной, а пропуски останутся незамеченными. */
export function reviewTargets(id: string, r: Result): Target[] {
  const all = targetsOf(r), pick = (t: Target) => createHash('sha1').update(id + t.key).digest('hex');
  return [...all.filter(t => t.state !== 'passed'), ...all.filter(t => t.state === 'passed').sort((a, b) => pick(a) < pick(b) ? -1 : 1).slice(0, 3)];
}

/** Чему научил сам клиент: последние решения по советам для этого продукта. Чужие отметки сюда не попадают, поэтому согласие не нужно. */
export async function feedbackOf(product: string, n = 16): Promise<Feedback> {
  const rows = await sql<{ status: string; reason: string | null; f: { title: string; replace: string } }>(`select d.status, d.reason, f.value as f from (select distinct on (x.run_id, x.finding_id) x.* from decisions x join runs r on r.id=x.run_id where r.project_id=$1 and not r.demo and r.state='done' order by x.run_id, x.finding_id, x.id desc) d
    join runs r on r.id=d.run_id cross join lateral jsonb_array_elements(r.result->'findings') f where f.value->>'id'=d.finding_id and d.status<>'new' order by d.id desc limit 60`, [product]);
  const seen = new Set<string>(), all = rows.filter(r => !seen.has(r.f.title) && seen.add(r.f.title)).map(r => ({ useful: r.status !== 'dismissed', advice: r.f.title, change: (r.f.replace ?? '').slice(0, 160), ...(r.reason ? { reason: r.reason.slice(0, 200) } : {}) }));
  const no = all.filter(x => !x.useful).slice(0, n / 2); return [...no, ...all.filter(x => x.useful).slice(0, n - no.length)];
}

// ---------- Наборы и версии ----------
type ExRow = { kind?: string; id: number; run_id: string; key: string; rule: string; expected: boolean; fix: string | null; advice: { title: string; was: string; advice: string }; site: string; country: string; niche: string };
const toEx = (e: ExRow): Example => ({ run: e.run_id, key: e.key, rule: e.rule, expected: e.expected, site: e.site, country: e.country, niche: e.niche });
async function pagesOf(ids: string[]): Promise<Pages> {
  const out: Pages = new Map(), runs = await sql<RunRow>('select * from runs where id = any($1)', [ids]), snaps = await sql<{ run_id: string; snap: Snap }>('select run_id, snap from scans where run_id = any($1) order by n', [ids]);
  for (const r of runs) { const mine = snaps.filter(s => s.run_id === r.id).map(s => s.snap); if (mine.length) out.set(r.id, { snaps: mine, meta: { kind: r.kind, device: r.device, profile: r.profile } }); } return out;
}
export async function collect(me: Me) {
  const ready = await sql<{ id: number; site: string }>("select e.id, e.site from examples e join sites s on s.host=e.site where s.split='train' and not e.excluded"), sites = new Set(ready.map(r => r.site)).size;
  if (ready.length < NEED.set || sites < NEED.setSites) throw new UserError(`Для набора нужно ${NEED.set} примеров с ${NEED.setSites} сайтов. Сейчас ${ready.length} с ${sites}`);
  const id = await tx(async q => {
    const [s] = await q<{ id: number }>('insert into sets(total,sites,author) values ($1,$2,$3) returning id', [ready.length, sites, me.name]);
    await q('insert into set_items(set_id,example_id) select $1, unnest($2::int[])', [s.id, ready.map(r => r.id)]); await q('update sets set frozen=true where id=$1', [s.id]); return s.id;
  });
  await note(me, 'Собран набор', `Набор ${id}: ${ready.length} примеров с ${sites} сайтов`); return { id };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export type Hand = { rule: string; limit?: number; off?: boolean };
/** Новая версия это прежняя версия плюс то, чему научил набор, плюс ручные правки инженера. */
export async function build(me: Me, b: { set: number | null; instructions: string | null; hand: Hand[] }) {
  const base = await live(), cfg = structuredClone(base.config); let changes: Change[] = [];
  if (b.set) {
    const rows = await sql<ExRow>('select e.*, r.kind from set_items i join examples e on e.id=i.example_id join runs r on r.id=e.run_id where i.set_id=$1 and not e.excluded order by e.id', [b.set]); if (!rows.length) throw new UserError('В наборе не осталось примеров');
    const ex = rows.map(toEx), r = learn(ex, await pagesOf([...new Set(ex.map(e => e.run))]), cfg.tune); cfg.tune = r.tune; changes = r.changes;
    if (aiReady()) cfg.samples = rows.filter(e => e.rule === 'ai-text').map(e => ({ ok: e.expected, section: e.kind, country: e.country, niche: e.niche, was: e.advice.was, advice: e.advice.advice, fix: e.fix ?? '' }));
  }
  for (const h of b.hand) {
    const l = LIMITS[h.rule], was = cfg.tune[h.rule] ?? {}, now: Tune = { ...was, ...(h.off === undefined ? {} : { off: h.off }), ...(l && h.limit !== undefined ? { limit: Math.min(l.max, Math.max(l.min, h.limit)) } : {}) }; if (!now.off) delete now.off; if (same(was, now)) continue;
    const put = (what: Change['what'], from: string, to: string) => changes.push({ rule: h.rule, name: ruleName(h.rule), what, from, to, fixed: 0, broke: 0, examples: 0, sites: 0 });
    if (now.limit !== was.limit && l) put('limit', `${was.limit ?? l.value} ${l.unit}`, `${now.limit ?? l.value} ${l.unit}`); if (!!now.off !== !!was.off) put('off', was.off ? 'выключена' : 'включена', now.off ? 'выключена' : 'включена'); cfg.tune[h.rule] = now;
  }
  if (b.instructions !== null) { const t = b.instructions.trim(); cfg.instructions = t === INSTRUCTIONS.trim() ? '' : t; }
  if (same(cfg, base.config)) throw new UserError(b.set ? 'По этому набору менять нечего: проверки уже отвечают так же, как эксперты. Нужны новые примеры' : 'Вы ничего не изменили');
  const text = [changes.length && `изменений в проверках: ${changes.length}`, !same(cfg.samples, base.config.samples) && `образцов для Claude: ${cfg.samples.length}`, cfg.instructions !== base.config.instructions && 'новые инструкции для Claude'].filter(Boolean).join(', ');
  const [v] = await sql<{ n: number }>('insert into versions(n,parent,set_id,config,changes,note,author) select max(n)+1,$1,$2,$3,$4,$5,$6 from versions returning n', [base.n, b.set, JSON.stringify(cfg), JSON.stringify(changes), text[0].toUpperCase() + text.slice(1), me.name]);
  await note(me, 'Собрана версия', `Версия ${v.n}: ${text}`); return { n: v.n };
}

// ---------- Экзамен ----------
type Judge = (a: Ask) => Promise<Answer>;
const g = globalThis as { __exam?: { n: number; done: number; all: number } | null };
export const examRunning = () => g.__exam ?? null;
export const aiChanged = (a: Config, b: Config) => a.instructions !== b.instructions || !same(a.samples, b.samples);

/** Claude отвечает по три раза на каждый экран, и засчитывается ответ большинства. */
async function askAll(ex: Example[], pages: Pages, brains: Brain[], judge: Judge) {
  const spots = [...new Set(ex.map(e => `${e.run} ${e.key.split('@')[1].split('#')[0]}`))].map(s => { const [run, n] = s.split(' '); return { run, n: Number(n) }; });
  const jobs = brains.flatMap((brain, b) => spots.flatMap(s => [0, 1, 2].map(() => ({ b, brain, ...s })))), votes = new Map<string, number>(), sum = brains.map(() => ({ usd: 0, rejected: 0 })); let next = 0; if (g.__exam) g.__exam.all = jobs.length;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let j = jobs[next++]; j; j = jobs[next++]) {
      const p = pages.get(j.run)!, { scan } = p.snaps.find(s => s.n === j.n)!, r = await judge({ section: sectionOf(p.meta.kind), scan, image: await readFile(path.join(SHOTS, j.run, `screen-${j.n}.webp`)), profile: p.meta.profile, found: [], brain: j.brain });
      sum[j.b].usd += r.usage.usd; sum[j.b].rejected += r.rejected; if (g.__exam) g.__exam.done++; await sql("insert into usage(what,version,input,output,usd) values ('exam',$1,$2,$3,$4)", [j.brain.version, r.usage.input, r.usage.output, r.usage.usd]);
      for (const k of new Set(r.drafts.map(d => aiKey(j.n, scan.els.find(e => e.id === d.targets[0])?.text ?? '')))) votes.set(`${j.b} ${j.run} ${k}`, (votes.get(`${j.b} ${j.run} ${k}`) ?? 0) + 1);
    }
  }));
  return brains.map((_, b) => ({ hits: ex.map(e => (votes.get(`${b} ${e.run} ${e.key}`) ?? 0) > 1), ...sum[b] }));
}
export async function exam(me: Me, n: number, judge: Judge | null = aiReady() ? advise : null) {
  if (g.__exam) throw new UserError('Другой экзамен ещё идёт'); g.__exam = { n, done: 0, all: 0 };
  try {
    const v = await version(n), base = await live(); if (v.state !== 'draft') throw new UserError('Экзамен сдают только черновики версий'); if (v.parent !== base.n) throw new UserError(`Версия ${n} собрана не от текущей версии ${base.n}. Соберите новую`);
    const rows = await sql<ExRow>("select e.* from examples e join sites s on s.host=e.site where s.split='exam' and not e.excluded order by e.id"), pages = await pagesOf([...new Set(rows.map(r => r.run_id))]), all = rows.map(toEx).filter(e => pages.has(e.run));
    if (all.length < NEED.tasks || new Set(all.map(e => e.site)).size < NEED.sites) throw new UserError(`Для экзамена нужно ${NEED.tasks} задач с ${NEED.sites} сайтов. Сейчас ${all.length} с ${new Set(all.map(e => e.site)).size}`);
    const [last] = await sql<{ tasks: number; base: number }>('select tasks, base from exams where version=$1 order by id desc limit 1', [n]); if (last && last.base === base.n && last.tasks === all.length) throw new UserError('Эта версия уже сдавала экзамен на этих задачах. Пересдача возможна, когда появятся новые');
    const changed = aiChanged(v.config, base.config), rules = all.filter(e => e.rule !== 'ai-text'), texts = changed && judge ? all.filter(e => e.rule === 'ai-text') : [], use = [...rules, ...texts];
    let was = answers(rules, pages, base.config.tune), now = answers(rules, pages, v.config.tune), ai: AiPart | null = null;
    if (texts.length) { const f = await facts(), [a, b] = await askAll(texts, pages, [brainOf(base, f), brainOf(v, f)], judge!); was = [...was, ...a.hits]; now = [...now, ...b.hits]; ai = { tasks: texts.length, usd: b.usd, usdBase: a.usd, rejected: b.rejected, rejectedBase: a.rejected }; }
    const score = compare(use, was, now), result = { score, ai, gates: gates(score, ai, changed) }, passed = result.gates.every(x => x.ok);
    await sql('insert into exams(version,base,tasks,result) values ($1,$2,$3,$4)', [n, base.n, all.length, JSON.stringify(result)]); await note(me, passed ? 'Экзамен сдан' : 'Экзамен не сдан', `Версия ${n}: ${Math.round(score.was)}% → ${Math.round(score.now)}%`); return { passed };
  } finally { g.__exam = null; }
}
export async function lastExam(n: number, liveN: number): Promise<ExamRow | null> {
  const [e] = await sql<{ base: number; tasks: number; result: Pick<ExamRow, 'score' | 'gates' | 'ai'>; at: string | Date }>('select * from exams where version=$1 order by id desc limit 1', [n]);
  return e ? { base: e.base, tasks: e.tasks, at: new Date(e.at).toISOString(), ...e.result, passed: e.result.gates.every(x => x.ok), current: e.base === liveN } : null;
}

// ---------- Пробный запуск, одобрение, выпуск, откат ----------
export async function trial(me: Me, n: number) {
  const v = await version(n), e = await lastExam(n, (await live()).n); if (v.state !== 'draft') throw new UserError('Пробный запуск начинают с черновика'); if (!e?.passed || !e.current) throw new UserError('Сначала версия должна сдать экзамен');
  await tx(async q => { await q("update versions set state='draft', trial_at=null where state='trial'"); await q('delete from shadow where version=$1', [n]); await q("update versions set state='trial', trial_at=now() where n=$1", [n]); }); await note(me, 'Начат пробный запуск', `Версия ${n}`);
}
/** Новая версия считает рядом с рабочей. Клиент видит только ответ рабочей. */
export async function shadow(run: string) {
  const [v] = await sql<VersionDb>("select * from versions where state='trial'"), r = v && await runRow(run); if (!v || !r || r.demo) return; const p = (await pagesOf([run])).get(run); if (!p) return;
  const was = replay(p.snaps, p.meta, (await live()).config.tune), now = replay(p.snaps, p.meta, v.config.tune);
  await sql('insert into shadow(run_id,version,added,removed) values ($1,$2,$3,$4) on conflict do nothing', [run, v.n, JSON.stringify([...now].filter(k => !was.has(k))), JSON.stringify([...was].filter(k => !now.has(k)))]);
}
export async function trialOf(v: VersionDb) {
  if (!v.trial_at || v.state !== 'trial') return null; const [s] = await sql<{ runs: number; added: number; removed: number }>('select count(*)::int as runs, coalesce(sum(jsonb_array_length(added)),0)::int as added, coalesce(sum(jsonb_array_length(removed)),0)::int as removed from shadow where version=$1', [v.n]);
  const days = Math.floor((Date.now() - +new Date(v.trial_at)) / 86_400_000); return { ...s, days, done: days >= NEED.trialDays || s.runs >= NEED.trialRuns };
}
type Vote = { member_id: number; name: string; at: string | Date };
export const votes = (n: number) => sql<Vote>('select a.member_id, m.name, a.at from approvals a join members m on m.id=a.member_id where a.version=$1 and a.at > coalesce((select max(at) from exams where version=$1), now()) order by a.id', [n]);
const late = (a: Vote) => Date.now() - +new Date(a.at) >= NEED.gapHours * 3_600_000;
const chiefs = async () => Number((await sql<{ n: number }>('select count(*)::int as n from members where active and role = any($1)', [CAN.approve]))[0].n);
/** Версию одобряют двое. Если такой человек один, второй раз он подтверждает не раньше чем через сутки. */
export async function approval(n: number, me: Me | null, exam: ExamRow | null) {
  const all = await votes(n), people = new Set(all.map(a => a.member_id)).size, solo = await chiefs() < 2, done = people > 1 || solo && all.length > 1, mine = all.filter(a => a.member_id === me?.id).at(-1);
  const no = !me || !CAN.approve.includes(me.role as Role) ? 'Одобряют владелец и администратор' : !exam?.passed || !exam.current ? 'Сначала нужен сданный экзамен' : done ? 'Одобрения собраны' : mine && !solo ? 'Вы уже одобрили. Нужен ещё один человек' : mine && !late(mine) ? 'Второе подтверждение возможно через сутки' : '';
  return { all, done, solo, can: { ok: !no, text: no || (mine ? 'Подтвердить второй раз' : 'Одобрить') } };
}
export async function approve(me: Me, n: number) {
  const v = await version(n), a = await approval(n, me, await lastExam(n, (await live()).n)); if (!['draft', 'trial'].includes(v.state)) throw new UserError('Эту версию одобрять не нужно'); if (!a.can.ok) throw new UserError(a.can.text);
  await sql('insert into approvals(version,member_id) values ($1,$2)', [n, me.id]); await note(me, 'Одобрена версия', `Версия ${n}`);
}
export async function releaseGates(v: VersionDb, exam: ExamRow | null): Promise<Gate[]> {
  const t = await trialOf(v), a = await approval(v.n, null, exam);
  return [
    { ok: !!exam?.passed && exam.current, name: 'Экзамен сдан', text: !exam ? 'Ещё не сдавала' : !exam.current ? 'Сравнивали с прежней версией, соберите новую' : exam.passed ? `${Math.round(exam.score.was)}% → ${Math.round(exam.score.now)}% верных ответов` : 'Условия не выполнены' },
    { ok: !!t?.done, name: 'Пробный запуск', text: t ? `${t.runs} из ${NEED.trialRuns} анализов или ${t.days} из ${NEED.trialDays} дней` : 'Ещё не начат' },
    { ok: a.done, name: a.solo ? 'Два подтверждения с разницей в сутки' : 'Одобрили двое', text: a.all.length ? a.all.map(x => x.name).join(', ') : 'Пока никто' }
  ];
}
export async function release(me: Me, n: number) {
  const v = await version(n), base = await live(); if (v.state !== 'trial') throw new UserError('Выпустить можно только версию после пробного запуска');
  const bad = (await releaseGates(v, await lastExam(n, base.n))).filter(x => !x.ok); if (bad.length) throw new UserError(`Не выполнено: ${bad.map(x => x.name.toLowerCase()).join(', ')}`);
  await tx(async q => { await q("update versions set state='old' where state='live'"); await q("update versions set state='live', live_at=now() where n=$1", [n]); }); await note(me, 'Выпущена версия', `Версия ${n} вместо ${base.n}`);
}
/** Возврат действует сразу: следующий анализ пойдёт уже на прежней версии. */
export async function rollback(me: Me, n: number) {
  const v = await version(n), base = await live(); if (v.state !== 'old') throw new UserError('Вернуть можно только версию, которая уже работала');
  await tx(async q => { await q("update versions set state='draft', trial_at=null where state='trial'"); await q("update versions set state='old' where state='live'"); await q("update versions set state='live', live_at=now() where n=$1", [n]); }); await note(me, 'Возвращена версия', `Версия ${n} вместо ${base.n}`);
}
export async function reject(me: Me, n: number) { const r = await sql("update versions set state='rejected' where n=$1 and state in ('draft','trial') returning n", [n]); if (!r.length) throw new UserError('Эту версию отклонить нельзя'); await note(me, 'Отклонена версия', `Версия ${n}`); }
export const saveSnap = (run: string, s: Snap) => sql('insert into scans(run_id,n,snap) values ($1,$2,$3) on conflict (run_id,n) do update set snap=excluded.snap', [run, s.n, JSON.stringify(clean(s))]);
