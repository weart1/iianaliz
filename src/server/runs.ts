import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import type { Kind, Profile, Result, Run, RunInput, Status } from '../engine/types';
import { analyze } from '../engine/analyze';
import { DEMOS, DEMO_PROFILE } from '../engine/demo';
import { UserError, parseUrl } from '../engine/safety';
import { sql } from './db';
import { note } from './journal';
import { PROJECT, SHOTS, liveBrain, saveSnap, shadow } from './training';

export { SHOTS };
const LIMIT_MS = 6 * 60_000;
export const EMPTY: Profile = { name: '', product: '', offer: '', country: '', language: '', audience: '', price: null, period: '', currency: '', income: null, culture: '' };
const g = globalThis as { __worker?: boolean };

export async function getProfile(): Promise<Profile> {
  const [r] = await sql<{ profile: Profile }>('select profile from projects where id=$1', [PROJECT]); if (r) return { ...EMPTY, ...r.profile };
  await sql('insert into projects(id,profile) values ($1,$2) on conflict do nothing', [PROJECT, JSON.stringify(EMPTY)]); return EMPTY;
}
export async function saveProfile(p: Profile) { await getProfile(); await sql('update projects set profile=$2, updated_at=now() where id=$1', [PROJECT, JSON.stringify(p)]); return p; }

type Row = { id: string; kind: Kind; device: Run['device']; title: string; steps: Run['steps']; profile: Profile; demo: boolean; state: Run['state']; stage: string; error: string | null; result: Result | null; created_at: string | Date };
const toRun = (r: Row, d: { finding_id: string; status: Status }[] = []): Run => {
  const by = new Map(d.map(x => [x.finding_id, x.status]));
  return { id: r.id, kind: r.kind, device: r.device, title: r.title, steps: r.steps, profile: r.profile, demo: r.demo, state: r.state, stage: r.stage, error: r.error, createdAt: new Date(r.created_at).toISOString(), result: r.result && { ...r.result, findings: r.result.findings.map(f => ({ ...f, status: by.get(f.id) ?? 'new' })) } };
};
const LATEST = 'select distinct on (run_id, finding_id) run_id, finding_id, status from decisions';

export async function listRuns(): Promise<Run[]> {
  const rows = await sql<Row>('select * from runs where project_id=$1 order by created_at desc limit 100', [PROJECT]);
  const d = await sql<{ run_id: string; finding_id: string; status: Status }>(`${LATEST} order by run_id, finding_id, id desc`);
  return rows.map(r => toRun(r, d.filter(x => x.run_id === r.id)));
}
export async function getRun(id: string): Promise<Run | null> {
  const [r] = await sql<Row>('select * from runs where id=$1', [id]); if (!r) return null;
  return toRun(r, await sql(`${LATEST} where run_id=$1 order by run_id, finding_id, id desc`, [id]));
}

export async function createRun(input: RunInput, demo = false) {
  for (const s of input.steps) if (s.url) s.url = parseUrl(s.url).href;
  if (!input.steps.some(s => s.url)) throw new UserError('Добавьте хотя бы одну ссылку');
  const id = randomBytes(8).toString('hex'), own = await getProfile();
  const title = input.title.trim() || new URL(input.steps.find(s => s.url)!.url).hostname.replace(/^www\./, '');
  await sql('insert into runs(id,project_id,kind,device,title,steps,profile,demo,stage) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, PROJECT, input.kind, input.device, title, JSON.stringify(input.steps), JSON.stringify({ ...(demo ? DEMO_PROFILE : own), about: input.about?.trim() || undefined }), demo, 'Ждёт очереди']);
  void work(); return id;
}
export const createDemo = (k: Kind) => createRun(structuredClone(DEMOS[k]), true);

/** Оценённый разбор остаётся как есть: на него ссылаются примеры. Вместо него запускается новый. */
export async function retryRun(id: string): Promise<string | null> {
  if ((await sql('select 1 from reviews where run_id=$1 limit 1', [id])).length) { const old = await getRun(id); return old && createRun({ kind: old.kind, device: old.device, title: old.title, steps: old.steps, about: old.profile.about }, old.demo); }
  const r = await sql("update runs set state='queued', stage='Ждёт очереди', error=null, result=null, finished_at=null, created_at=now() where id=$1 and state in ('done','failed') returning id", [id]);
  if (r.length) { await sql('delete from decisions where run_id=$1', [id]); await sql('delete from scans where run_id=$1', [id]); void work(); } return r.length ? id : null;
}
export async function removeRun(id: string) {
  const [e] = await sql<{ n: number }>('select count(*)::int as n from examples where run_id=$1', [id]), r = await sql('delete from runs where id=$1 returning id', [id]); if (r.length && e.n) await note(null, 'Удалён анализ', `Вместе с ним удалено примеров: ${e.n}`); if (r.length) await rm(path.join(SHOTS, id), { recursive: true, force: true }); return r.length > 0;
}
export async function decide(id: string, finding: string, status: Status, reason: string | null) {
  const run = await getRun(id); if (!run?.result?.findings.some(f => f.id === finding)) return false;
  await sql('insert into decisions(run_id,finding_id,status,reason) values ($1,$2,$3,$4)', [id, finding, status, reason]); return true;
}

/** После перезапуска сервера незаконченные разборы возвращаются в очередь. */
export async function resume() { await sql("update runs set state='queued', stage='Ждёт очереди' where state='running'"); void work(); }

/** Берёт разборы по одному: браузер тяжёлый, а порядок для человека важнее скорости. */
async function work() {
  if (g.__worker) return; g.__worker = true;
  try {
    for (;;) {
      const [r] = await sql<Row>("update runs set state='running', stage='Готовим браузер' where id=(select id from runs where state='queued' order by created_at limit 1 for update skip locked) returning *");
      if (!r) break; const dir = path.join(SHOTS, r.id); let timer: NodeJS.Timeout | undefined;
      try {
        await rm(dir, { recursive: true, force: true });
        const brain = await liveBrain(); await sql('update runs set version=$2 where id=$1', [r.id, brain.version]);
        const stop = new AbortController(), late = new Promise<never>((_, no) => { timer = setTimeout(() => { stop.abort(); no(new UserError('Страница слишком долго отвечает. Попробуйте ещё раз или уменьшите число шагов')); }, LIMIT_MS); });
        const result = await Promise.race([analyze({ kind: r.kind, device: r.device, title: r.title, steps: r.steps }, r.profile, { dir, signal: stop.signal, brain, onSnap: s => stop.signal.aborted ? undefined : saveSnap(r.id, s), onStage: s => sql("update runs set stage=$2 where id=$1 and state='running'", [r.id, s]) }), late]);
        await sql("update runs set state='done', stage='', result=$2, finished_at=now() where id=$1", [r.id, JSON.stringify(result)]);
        if (result.usage) await sql("insert into usage(what,version,input,output,usd) values ('run',$1,$2,$3,$4)", [brain.version, result.usage.input, result.usage.output, result.usage.usd]);
        await shadow(r.id).catch(e => console.error('Пробная версия не посчиталась:', e));
      } catch (e) {
        if (!(e instanceof UserError)) console.error('Разбор не удался:', e);
        await sql("update runs set state='failed', stage='', error=$2, finished_at=now() where id=$1", [r.id, e instanceof UserError ? e.message : 'Внутренняя ошибка. Подробности в журнале сервера, запустите разбор ещё раз']);
      } finally { clearTimeout(timer); }
      if (!(await sql('select 1 from runs where id=$1', [r.id])).length) await rm(dir, { recursive: true, force: true });
    }
  } catch (e) { console.error('Очередь остановилась:', e); } finally { g.__worker = false; }
  if ((await sql("select 1 from runs where state='queued' limit 1").catch(() => [])).length) setTimeout(() => void work(), 1000);
}
