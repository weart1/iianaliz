// Наполняет базу в памяти выдуманными людьми, сайтами и оценками и проводит их через настоящую админку. Нужна только витрине.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Run } from '../src/engine/types';
import type { Snap } from '../src/engine/replay';
import { labRun, labSite } from './lab';

export async function school(runs: { run: Run; snaps: Snap[] }[]) {
  const dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-show-')); Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1' }); for (const k of ['DATABASE_URL', 'APP_HOST', 'ANTHROPIC_API_KEY']) delete process.env[k];
  const { view, action } = await import('../src/server/admin'), tr = await import('../src/server/training'), { sql } = await import('../src/server/db');
  const get = (n: string, t: string, q = '') => view(n, t, new URLSearchParams(q)), post = async (n: string, t: string | undefined, b: object = {}) => (await action(n, t, b))!;
  const pass = 'учебный пароль', owner = (await post('setup', undefined, { login: 'anna', name: 'Анна', password: pass })).token!, seat: Record<string, string> = { owner };
  for (const [login, name, role] of [['vera', 'Вера', 'expert'], ['oleg', 'Олег', 'expert'], ['ilya', 'Илья', 'engineer'], ['nina', 'Нина', 'admin']]) { const first = ((await post('member-add', owner, { login, name, role })).data as { password: string }).password, t = (await post('login', undefined, { login, password: first })).token!; await post('password', t, { was: first, now: pass }); seat[login] = t; }
  await tr.setConsent(true);
  const me = async (t: string) => ((await get('me', t)) as { me: Parameters<typeof tr.grade>[0] }).me, vera = await me(seat.vera), oleg = await me(seat.oleg), anna = await me(owner);
  type G = Parameters<typeof tr.grade>[1]; let k = 0;
  const lab = async (from: number, to: number, days: number) => { for (let i = from; i < to; i++) {
    const s = labSite(i), id = await labRun(sql, tr.saveSnap, s, i, new Date(Date.now() - days * 86_400_000 + i * 5_400_000)), r = (await tr.runRow(id)).result, all = tr.reviewTargets(id, r), keys = new Set([...all.map(t => t.key), ...Object.keys(s.truth).map(x => `${x}@0`)]);
    for (const key of keys) {
      const rule = key.split('@')[0], shown = r.findings.some(f => f.key === key), plain = s.truth[rule] ?? shown, real = (i * 7 + rule.length * 3) % 37 === 0 ? !plain : plain, say = (yes: boolean): G => ({ run: id, key, fix: null, reason: null, ...(shown ? yes ? { grade: 'right' } : { grade: 'wrong', reason: 'Порог слишком строгий' } : yes ? { grade: 'missed', reason: 'Порог слишком мягкий' } : { grade: 'right' }) } as G);
      // На живых страницах бывают исключения, поэтому правда не всегда совпадает с простым порогом. Иногда люди расходятся, и спор решает третий.
      const split = ++k % 13 === 0; await tr.grade(vera, say(real)); await tr.grade(oleg, say(split ? !real : real)); if (split) await tr.grade(anna, say(real));
    }
  } };
  await lab(0, 40, 13);
  await post('build', seat.ilya, { hand: [{ rule: 'tap', limit: 48 }] }); await post('exam', seat.ilya, { n: 2 }); await post('reject', seat.ilya, { n: 2 });
  await post('collect', seat.ilya); await post('build', seat.ilya, { set: 1 }); const done = (await post('exam', seat.ilya, { n: 3 })).data as { passed: boolean }; if (!done.passed) throw new Error(`Учебная версия не сдала экзамен: ${JSON.stringify(await tr.lastExam(3, 1))}`); await post('trial', seat.ilya, { n: 3 }); await sql("update versions set trial_at = now() - interval '3 days' where n=3"); await post('approve', seat.nina, { n: 3 });
  await lab(40, 53, 5); for (let i = 40; i < 53; i++) await tr.shadow(`1ab${String(i).padStart(13, '0')}`);
  for (const { run: r, snaps } of runs) { await sql("insert into runs(id,project_id,kind,device,title,steps,profile,state,result,version,created_at,finished_at) values ($1,'main',$2,$3,$4,$5,$6,'done',$7,1,now(),now() + interval '10 seconds')", [r.id, r.kind, r.device, r.title, JSON.stringify(r.steps), JSON.stringify(r.profile), JSON.stringify(r.result)]); for (const s of snaps) await tr.saveSnap(r.id, s); }
  const fact = (b: object) => ({ sourceName: 'Выдуманный источник для примера', sourceUrl: 'https://source.example/', validUntil: '2027-12-31', ...b });
  await post('fact-add', seat.vera, fact({ rule: 'price', text: 'Учебный факт: на этом рынке ждут цену сразу с налогом', country: 'Польша' })); await post('fact-approve', seat.oleg, { id: 1 }); await post('fact-add', seat.oleg, fact({ rule: 'trust', text: 'Учебный факт: покупатели ищут адрес и телефон продавца', country: 'Германия' }));
  const names = ['me', 'overview', 'runs', 'queue', 'training', 'examples', 'versions', 'facts', 'consents', 'journal', 'team'], out = Object.fromEntries(await Promise.all(names.map(async n => [n, await get(n, owner)]))), tasks: Record<string, unknown> = {};
  for (const i of (out.queue as { items: { run: string; key: string }[] }).items) tasks[`${i.run} ${i.key}`] = await get('task', owner, new URLSearchParams({ run: i.run, key: i.key }).toString());
  await rm(dir, { recursive: true, force: true }); return { ...out, tasks };
}
