import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { CreativeInput, Kind, PageKind, Profile, Result, Run, RunInput, Status } from '../engine/types';
import { analyze } from '../engine/analyze';
import { DEMOS, DEMO_PROFILE } from '../engine/demo';
import { UserError, parseUrl } from '../engine/safety';
import { fill } from '../engine/traffic';
import { trafficFor } from './analytics';
import { runCreative, runPath } from './creatives';
import { sql } from './db';
import { note } from './journal';
import { traced } from './llm-tracing';
import { plog } from './ph-logs';
import { refund, spend } from './products';
import { trackIn } from './track';
import { PROJECT, SHOTS, feedbackOf, liveBrain, saveSnap, shadow } from './training';

export { SHOTS };
const LIMIT_MS = 6 * 60_000;
export const EMPTY: Profile = { name: '', product: '', offer: '', country: '', language: '', audience: '', price: null, period: '', currency: '', income: null, culture: '' };
const g = globalThis as { __worker?: boolean };

/** Файлы рекламы лежат в папке анализа: второй раз их взять неоткуда. Таких анализов нет в очереди экспертов и в пробных версиях. */
const files = (k: Kind): k is 'creative' | 'path' => k === 'creative' || k === 'path';
/** Сколько страниц тарифа займёт анализ. Учебные примеры бесплатны. */
const cost = (steps: RunInput['steps'], demo: boolean) => demo ? 0 : steps.filter(s => s.url).length;
// Кабинет по умолчанию основной. Забытый параметр покажет пустоту, а не чужие данные.
export async function getProfile(p = PROJECT): Promise<Profile> {
  const [r] = await sql<{ profile: Profile }>('select profile from projects where id=$1', [p]); if (r) return { ...EMPTY, ...r.profile };
  await sql('insert into projects(id,profile) values ($1,$2) on conflict do nothing', [p, JSON.stringify(EMPTY)]); return EMPTY;
}
export async function saveProfile(p: Profile, id = PROJECT) { await getProfile(id); await sql('update projects set profile=$2, updated_at=now() where id=$1', [id, JSON.stringify(p)]); return p; }

type Row = { id: string; project_id: string; kind: Kind; device: Run['device']; title: string; steps: Run['steps']; profile: Profile; demo: boolean; state: Run['state']; stage: string; error: string | null; result: Result | null; creative: CreativeInput | null; created_at: string | Date };
const toRun = (r: Row, d: { finding_id: string; status: Status }[] = []): Run => {
  const by = new Map(d.map(x => [x.finding_id, x.status]));
  return { id: r.id, kind: r.kind, device: r.device, title: r.title, steps: r.steps, profile: r.profile, demo: r.demo, state: r.state, stage: r.stage, error: r.error, createdAt: new Date(r.created_at).toISOString(), result: r.result && { ...r.result, findings: r.result.findings.map(f => ({ ...f, status: by.get(f.id) ?? 'new' })) } };
};
const LATEST = 'select distinct on (run_id, finding_id) run_id, finding_id, status from decisions';

export async function listRuns(p = PROJECT): Promise<Run[]> {
  const rows = await sql<Row>('select * from runs where project_id=$1 order by created_at desc limit 100', [p]);
  const d = await sql<{ run_id: string; finding_id: string; status: Status }>(`${LATEST} where run_id = any($1) order by run_id, finding_id, id desc`, [rows.map(r => r.id)]);
  return rows.map(r => toRun(r, d.filter(x => x.run_id === r.id)));
}
export async function getRun(id: string, p = PROJECT): Promise<Run | null> {
  const [r] = await sql<Row>('select * from runs where id=$1 and project_id=$2', [id, p]); if (!r) return null;
  return toRun(r, await sql(`${LATEST} where run_id=$1 order by run_id, finding_id, id desc`, [id]));
}

export async function createRun(input: RunInput, demo = false, p = PROJECT) {
  for (const s of input.steps) if (s.url) s.url = parseUrl(s.url).href;
  if (!input.steps.some(s => s.url)) throw new UserError('Add at least one link');
  const id = randomBytes(8).toString('hex'), own = await getProfile(p); await spend(p, id, cost(input.steps, demo));
  const title = input.title.trim() || new URL(input.steps.find(s => s.url)!.url).hostname.replace(/^www\./, '');
  await sql('insert into runs(id,project_id,kind,device,title,steps,profile,demo,stage) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, p, input.kind, input.device, title, JSON.stringify(input.steps), JSON.stringify({ ...(demo ? DEMO_PROFILE : own), about: input.about?.trim() || undefined }), demo, 'Waiting in the queue']);
  void trackIn(p, 'analysis_started', { kind: input.kind, device: input.device, steps_count: input.steps.length, pages_charged: cost(input.steps, demo), is_demo: demo });
  void work(); return id;
}
export const createDemo = (k: PageKind, p = PROJECT) => createRun(structuredClone(DEMOS[k]), true, p);

/** Оценённый разбор остаётся как есть: на него ссылаются примеры. Вместо него запускается новый. */
export async function retryRun(id: string, p = PROJECT): Promise<string | null> {
  const old = await getRun(id, p); if (!old || (old.state !== 'done' && old.state !== 'failed')) return null;
  if (!files(old.kind) && (await sql('select 1 from reviews where run_id=$1 limit 1', [id])).length) return createRun({ kind: old.kind, device: old.device, title: old.title, steps: old.steps, about: old.profile.about }, old.demo, p);
  await spend(p, id, old.demo ? 0 : old.kind === 'path' ? 2 : old.kind === 'creative' ? 1 : cost(old.steps, false));
  const r = await sql("update runs set state='queued', stage='Waiting in the queue', error=null, result=null, finished_at=null, created_at=now() where id=$1 and state in ('done','failed') returning id", [id]);
  if (r.length) { await sql('delete from decisions where run_id=$1', [id]); await sql('delete from scans where run_id=$1', [id]); void work(); } return r.length ? id : null;
}
export async function removeRun(id: string, p = PROJECT) {
  const [e] = await sql<{ n: number }>('select count(*)::int as n from examples where run_id=$1', [id]), r = await sql('delete from runs where id=$1 and project_id=$2 returning id', [id, p]); if (r.length && e.n) await note(null, 'Удалён анализ', `Вместе с ним удалено примеров: ${e.n}`); if (r.length) await rm(path.join(SHOTS, id), { recursive: true, force: true }); return r.length > 0;
}
export async function decide(id: string, finding: string, status: Status, reason: string | null, p = PROJECT) {
  const run = await getRun(id, p); if (!run?.result?.findings.some(f => f.id === finding)) return false;
  await sql('insert into decisions(run_id,finding_id,status,reason) values ($1,$2,$3,$4)', [id, finding, status, reason]);
  void trackIn(p, 'finding_decided', { status, run_kind: run.kind, has_reason: !!reason }); return true;
}

/** После перезапуска сервера незаконченные разборы возвращаются в очередь. */
export async function resume() { await sql("update runs set state='queued', stage='Waiting in the queue' where state='running'"); void work(); }

/** Первыми идут анализы тарифа Elite, остальные по порядку. Берёт разборы по одному: браузер тяжёлый, а порядок для человека важнее скорости. */
export async function work() {
  if (g.__worker) return; g.__worker = true;
  try {
    for (;;) {
      const [r] = await sql<Row>("update runs set state='running', stage=case when kind in ('creative','path') then 'Opening your creative' else 'Getting the browser ready' end where id=(select r.id from runs r join projects p on p.id=r.project_id left join accounts a on a.id=p.account_id where r.state='queued' order by coalesce(a.plan='elite',false) desc, r.created_at limit 1 for update of r skip locked) returning *");
      if (!r) break; const dir = path.join(SHOTS, r.id), started = Date.now(); let timer: NodeJS.Timeout | undefined;
      try {
        if (!files(r.kind)) await rm(dir, { recursive: true, force: true });
        const brain = await liveBrain(); await sql('update runs set version=$2 where id=$1', [r.id, brain.version]);
        const stop = new AbortController(), late = new Promise<never>((_, no) => { timer = setTimeout(() => { stop.abort(); no(new UserError(r.kind === 'creative' ? 'This takes too long. Please try again' : 'The page takes too long to respond. Try again or use fewer steps')); }, LIMIT_MS); });
        const stage = (s: string) => sql("update runs set stage=$2 where id=$1 and state='running'", [r.id, s]), kind = r.kind;
        const feedback = r.demo ? [] : await feedbackOf(r.project_id);
        const traffic = r.demo || kind === 'creative' ? null : await trafficFor(r.project_id, r.steps.map(s => s.url), r.device);
        const result = await traced(r.project_id, r.id, kind, () => Promise.race([kind === 'creative' ? runCreative(dir, r.creative!, r.profile, r.demo, stage, feedback) : kind === 'path' ? runPath(dir, r.creative!, { url: r.steps[0].url, device: r.device, title: r.title }, r.profile, r.demo, { feedback, traffic, signal: stop.signal, brain, onStage: stage }) : analyze({ kind, device: r.device, title: r.title, steps: kind === 'funnel' ? fill(r.steps, traffic) : r.steps }, r.profile, { dir, feedback, traffic, signal: stop.signal, brain, onSnap: s => stop.signal.aborted ? undefined : saveSnap(r.id, s), onStage: stage }), late]));
        await sql("update runs set state='done', stage='', result=$2, finished_at=now() where id=$1", [r.id, JSON.stringify(result)]);
        if (result.usage) await sql("insert into usage(what,version,input,output,usd,account_id) values ('run',$1,$2,$3,$4,(select account_id from projects where id=$5))", [brain.version, result.usage.input, result.usage.output, result.usage.usd, r.project_id]);
        plog('info', 'analysis completed', { run_id: r.id, kind, is_demo: r.demo, findings_count: result.findings.length, duration_seconds: Math.round((Date.now() - started) / 1000) });
        void trackIn(r.project_id, 'analysis_completed', { kind, device: r.device, is_demo: r.demo, steps_count: r.steps.length, findings_count: result.findings.length, duration_seconds: Math.round((Date.now() - started) / 1000) });
        if (!files(kind)) await shadow(r.id).catch(e => console.error('Пробная версия не посчиталась:', e));
      } catch (e) {
        if (!(e instanceof UserError)) console.error('Разбор не удался:', e);
        await sql("update runs set state='failed', stage='', error=$2, finished_at=now() where id=$1", [r.id, e instanceof UserError ? e.message : 'Something went wrong on our side. Please run the analysis again']); await refund(r.id);
        plog(e instanceof UserError ? 'warn' : 'error', 'analysis failed', { run_id: r.id, kind: r.kind, is_demo: r.demo, is_user_error: e instanceof UserError });
        void trackIn(r.project_id, 'analysis_failed', { kind: r.kind, device: r.device, is_demo: r.demo, is_user_error: e instanceof UserError });
      } finally { clearTimeout(timer); }
      if (!(await sql('select 1 from runs where id=$1', [r.id])).length) await rm(dir, { recursive: true, force: true });
    }
  } catch (e) { console.error('Очередь остановилась:', e); } finally { g.__worker = false; }
  if ((await sql("select 1 from runs where state='queued' limit 1").catch(() => [])).length) setTimeout(() => void work(), 1000);
}
