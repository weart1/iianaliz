import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Me, Views } from '../src/admin/shared';
import { labRun, labSite, type LabSite } from '../scripts/lab';

type A = typeof import('../src/server/admin'); let admin: A, auth: typeof import('../src/server/auth'), tr: typeof import('../src/server/training'), sql: typeof import('../src/server/db').sql, runs: typeof import('../src/server/runs'), dir = '';
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-admin-')); Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1' }); delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; delete process.env.APP_HOST; admin = await import('../src/server/admin'); auth = await import('../src/server/auth'); tr = await import('../src/server/training'); runs = await import('../src/server/runs'); ({ sql } = await import('../src/server/db')); });
afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

const get = async <K extends keyof Views>(name: K, token?: string, q = ''): Promise<Views[K]> => await admin.view(name, token, new URLSearchParams(q)) as Views[K];
const post = async (name: string, token: string | undefined, body: object = {}) => (await admin.action(name, token, body))!;
const tokens: Record<string, string> = {}, PASS = 'длинный пароль 1';
async function member(role: string, name: string) {
  const { data } = await post('member-add', tokens.owner, { login: name, name, role }), first = (await post('login', undefined, { login: name, password: (data as { password: string }).password })).token!;
  await expect(get('overview', first)).rejects.toThrow('временный пароль'); await post('password', first, { was: (data as { password: string }).password, now: PASS }); tokens[name] = first;
}

describe('вход', () => {
  it('первый человек становится владельцем, второй так не может', async () => {
    expect(await get('me')).toMatchObject({ state: 'setup', needCode: false }); await expect(post('setup', undefined, { login: 'Boss', name: 'Ася', password: 'коротко' })).rejects.toThrow('короче');
    tokens.owner = (await post('setup', undefined, { login: 'Boss', name: 'Ася', password: PASS })).token!; expect(await get('me', tokens.owner)).toMatchObject({ state: 'in', me: { login: 'boss', role: 'owner', need: null } });
    await expect(post('setup', undefined, { login: 'evil', name: 'x', password: PASS })).rejects.toThrow('уже создан'); expect((await get('me')).state).toBe('out'); await expect(get('overview')).rejects.toMatchObject({ status: 401 });
  });
  it('роли видят только своё', async () => {
    await member('expert', 'eva'); await member('expert', 'ed'); await member('engineer', 'ira'); await member('support', 'sam'); await member('admin', 'ada');
    for (const [who, name] of [['sam', 'queue'], ['sam', 'examples'], ['ira', 'queue'], ['eva', 'journal'], ['ada', 'team'], ['ada', 'queue']] as const) await expect(get(name, tokens[who]), `${who} ${name}`).rejects.toMatchObject({ status: 403 });
    await expect(post('approve', tokens.ira, { n: 1 })).rejects.toMatchObject({ status: 403 }); await expect(post('build', tokens.ada, {})).rejects.toMatchObject({ status: 403 });
    expect(await admin.view('constructor', tokens.owner, new URLSearchParams())).toBeNull(); expect(await admin.action('toString', tokens.owner, {})).toBeNull();
  });
  it('код подходит один раз, а подбор пароля закрывает вход', async () => {
    const { data } = await post('totp-start', tokens.sam), secret = (data as { secret: string }).secret.replace(/ /g, ''); await post('totp-on', tokens.sam, { code: auth.codeAt(secret, auth.stepNow()) });
    const go = (code = '') => post('login', undefined, { login: 'sam', password: PASS, code }); expect((await go()).data).toEqual({ need: 'code' });
    await expect(go(auth.codeAt(secret, auth.stepNow()))).rejects.toThrow('Неверное'); expect((await go(auth.codeAt(secret, auth.stepNow() + 1))).token).toBeTruthy(); await expect(go(auth.codeAt(secret, auth.stepNow() + 1))).rejects.toThrow('Неверное');
    for (let i = 0; i < 5; i++) await expect(post('login', undefined, { login: 'ada', password: 'мимо' })).rejects.toThrow('Неверное'); await expect(post('login', undefined, { login: 'ada', password: PASS })).rejects.toThrow('Неверное');
    await sql("update members set locked_until=null where login='ada'"); expect((await post('login', undefined, { login: 'ada', password: PASS })).token).toBeTruthy();
  });
  it('код считается по стандарту RFC 6238', () => expect(auth.codeAt('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)).toBe('287082'));
  it('закрытый доступ и конец сеанса действуют сразу', async () => { const sam = (await get('team', tokens.owner)).find(m => m.login === 'sam')!; await post('member-set', tokens.owner, { id: sam.id, role: 'support', active: false }); expect((await get('me', tokens.sam)).state).toBe('out'); const t = (await post('login', undefined, { login: 'ada', password: PASS })).token!; await sql("update sessions set expires_at = now() - interval '1 second' where token = (select token from sessions order by created_at desc limit 1)"); expect((await get('me', t)).state).toBe('out'); });
});

const ids: { id: string; site: LabSite }[] = [];
/** Оценка по известной правде: проверка сработала верно, зря или пропустила проблему. */
const mark = (state: string, real: boolean) => state === 'passed' ? real ? { grade: 'missed', reason: 'Элемент не замечен' } : { grade: 'right' } : real ? { grade: 'right' } : { grade: 'wrong', reason: 'Порог слишком строгий' };
const expertsGo = async (from: number, to: number) => {
  for (let i = from; i < to; i++) { const site = labSite(i), id = await labRun(sql, tr.saveSnap, site, i); ids.push({ id, site }); }
  for (const { id, site } of ids.slice(from)) for (const who of ['eva', 'ed']) { const me = (await get('me', tokens[who])).me!; for (const [rule, real] of Object.entries(site.truth)) { const failed = (await tr.runRow(id))!.result.checks.some(c => c.rule === rule && !c.ok); await tr.grade(me, { run: id, key: `${rule}@0`, reason: null, fix: null, ...mark(failed ? 'finding' : 'passed', real) } as Parameters<typeof tr.grade>[1]); } }
};

describe('от оценки до выпуска', () => {
  it('без согласия оценка не становится примером, и базу не обмануть', async () => {
    const site = labSite(0), id = await labRun(sql, tr.saveSnap, site, 0); ids.push({ id, site });
    const q = await get('queue', tokens.eva); expect(q.left).toBeGreaterThan(0); const { key } = q.items.find(i => i.state === 'passed')!; await post('grade', tokens.eva, { run: id, key, grade: 'right' });
    // Второй эксперт видит, что нужна ещё одна оценка, но не видит, какой была первая.
    const seen = await get('queue', tokens.ed), task = await get('task', tokens.ed, `run=${id}&key=${key}`); expect(seen.items.find(i => i.key === key)!.why).toBe('Нужно второе мнение'); expect(JSON.stringify([seen.items, task])).not.toMatch(/"grade"|"expected"|eva|"version"/);
    expect((await get('queue', tokens.eva)).items.some(i => i.key === key)).toBe(false); await expect(post('grade', tokens.eva, { run: id, key, grade: 'right' })).rejects.toThrow('уже оценили');
    expect((await post('grade', tokens.ed, { run: id, key, grade: 'right' })).data).toEqual({ example: false }); expect((await get('training', tokens.ira)).train).toBe(0);
    await sql("insert into sites(host,split) values ('lab-1.example','train')"); const put = (c: number) => sql("insert into examples(run_id,key,rule,expected,trust,site,consent_id) values ($1,'x@0','x',true,'high','lab-1.example',$2)", [id, c]);
    await expect(put(1)).rejects.toThrow('согласия'); await tr.setConsent(true); expect((await get('training', tokens.ira)).train).toBe(1);
    await tr.setConsent(false); await expect(put(1)).rejects.toThrow('согласия'); expect((await get('training', tokens.ira)).train).toBe(0); await tr.setConsent(true); expect((await get('training', tokens.ira)).train).toBe(1);
    await sql("insert into runs(id,project_id,kind,device,title,steps,profile,demo) values ('demo','main','landing','phone','','[]','{}',true)"); await expect(sql("insert into examples(run_id,key,rule,expected,trust,site,consent_id) values ('demo','x@0','x',true,'high','lab-1.example',3)")).rejects.toThrow('Учебный');
  });
  it('требует причину, а при споре зовёт третьего', async () => {
    const { id } = ids[0]; await expect(post('grade', tokens.eva, { run: id, key: 'tap@0', grade: 'missed' })).rejects.toThrow(); await expect(post('grade', tokens.eva, { run: id, key: 'trust@0', grade: 'wrong', reason: 'Слишком мелко' })).rejects.toThrow();
    const f = (await tr.runRow(id)).result.findings[0]; await expect(post('grade', tokens.eva, { run: id, key: f.key, grade: 'inexact', reason: 'Не учтён рынок' })).rejects.toThrow('как должно быть');
    await post('grade', tokens.eva, { run: id, key: f.key, grade: 'inexact', reason: 'Не учтён рынок', fix: 'Лучше так' }); await post('grade', tokens.ed, { run: id, key: f.key, grade: 'wrong', reason: 'Порог слишком строгий' });
    expect((await get('queue', tokens.owner)).items[0]).toMatchObject({ key: f.key, why: 'Мнения разошлись, нужен ещё один взгляд' }); expect((await post('grade', tokens.owner, { run: id, key: f.key, grade: 'right' })).data).toEqual({ example: true });
    expect((await get('examples', tokens.ira)).items.find(e => e.advice === f.title)).toMatchObject({ expected: true, fix: 'Лучше так', trust: 'high' });
  });
  it('собирает набор только из учебной части и замораживает его', async () => {
    await expect(post('collect', tokens.ira)).rejects.toThrow('нужно 30'); await sql('delete from runs where id=$1', [ids.pop()!.id]); await expertsGo(0, 34);
    const t = await get('training', tokens.ira); expect(t.exam).toBeGreaterThanOrEqual(50); expect(t.examSites).toBeGreaterThanOrEqual(10); expect(t.train).toBeGreaterThan(t.exam); await post('collect', tokens.ira);
    const [e] = await sql<{ id: number }>("select e.id from examples e join sites s on s.host=e.site where s.split='exam' limit 1"); await expect(sql('insert into set_items values (1,$1)', [e.id])).rejects.toThrow('заморожен'); await sql("insert into sets(author) values ('x')"); await expect(sql('insert into set_items values (2,$1)', [e.id])).rejects.toThrow('Экзаменационный'); await sql('delete from sets where id=2');
    expect((await get('examples', tokens.ira)).items.some(i => i.id === e.id)).toBe(false);
  });
  it('учит версию, проводит экзамен, пробный запуск, выпуск и мгновенный откат', async () => {
    expect((await post('build', tokens.ira, { set: 1 })).data).toEqual({ n: 2 }); await expect(post('build', tokens.ira, { hand: [{ rule: 'wall', limit: 45 }] })).resolves.toBeTruthy(); await expect(post('trial', tokens.ira, { n: 2 })).rejects.toThrow('экзамен'); await expect(post('approve', tokens.owner, { n: 2 })).rejects.toThrow('экзамен');
    expect((await post('exam', tokens.ira, { n: 2 })).data).toEqual({ passed: true }); await expect(post('exam', tokens.ira, { n: 2 })).rejects.toThrow('уже сдавала'); await expect(sql("update versions set config='{}' where n=2")).rejects.toThrow('нельзя менять');
    await post('trial', tokens.ira, { n: 2 }); await expect(post('release', tokens.owner, { n: 2 })).rejects.toThrow('пробный запуск'); await post('approve', tokens.owner, { n: 2 }); await expect(post('approve', tokens.owner, { n: 2 })).rejects.toThrow('ещё один'); await post('approve', tokens.ada, { n: 2 });
    for (let i = 40; i < 60; i++) await tr.shadow(await labRun(sql, tr.saveSnap, labSite(i), i)); const v = (await get('versions', tokens.ira)).items.find(v => v.n === 2)!; expect(v.trial).toMatchObject({ runs: 20, done: true }); expect(v.trial!.removed).toBeGreaterThan(0); expect(v.release.every(g => g.ok)).toBe(true);
    await post('release', tokens.owner, { n: 2 }); expect((await tr.liveBrain()).version).toBe(2); expect((await tr.liveBrain()).tune.wall.limit).toBeGreaterThan(50); await post('rollback', tokens.ira, { n: 1 }); expect((await tr.liveBrain()).version).toBe(1); await post('rollback', tokens.ada, { n: 2 }); expect((await tr.liveBrain()).version).toBe(2);
  });
  it('новые инструкции Claude без ключа не проходят, а с проверкой проходят по большинству ответов', async () => {
    const { INSTRUCTIONS } = await import('../src/engine/ai'); expect((await post('build', tokens.ira, { instructions: INSTRUCTIONS + '\nНе советуй менять заголовок без причины.' })).data).toEqual({ n: 4 }); expect((await post('exam', tokens.ira, { n: 4 })).data).toEqual({ passed: false });
    const row = (await get('versions', tokens.ira)).items.find(v => v.n === 4)!; expect(row.newText).toBe(true); expect(row.exam!.gates.find(g => g.name.includes('Claude'))!.ok).toBe(false);
    // Подставной Claude: новая версия советует только там, где согласны эксперты, прежняя молчит.
    const { print } = await import('../src/engine/replay'), { mkdir, writeFile } = await import('node:fs/promises'), rows = await sql<{ id: string; host: string }>("select distinct on (s.host) r.id, s.host from runs r join examples e on e.run_id=r.id join sites s on s.host=e.site where s.split='exam' order by s.host, r.id"), [c] = await sql<{ id: number }>('select max(id)::int as id from consents');
    for (const { id, host } of rows) {
      await mkdir(path.join(dir, 'shots', id), { recursive: true }); await writeFile(path.join(dir, 'shots', id, 'screen-0.webp'), 'x');
      const [{ snap }] = await sql<{ snap: { scan: { els: { text: string }[] } } }>('select snap from scans where run_id=$1', [id]);
      for (const [i, yes] of [[0, true], [1, false]] as const) await sql("insert into examples(run_id,key,rule,expected,trust,site,consent_id) values ($1,$2,'ai-text',$3,'high',$4,$5)", [id, `ai-text@0#${print(snap.scan.els[i].text)}`, yes, host, c.id]);
    }
    expect((await post('build', tokens.ira, { instructions: INSTRUCTIONS + '\nПиши ещё короче.' })).data).toEqual({ n: 5 });
    // Второй ответ из трёх намеренно плохой: решает большинство.
    const seen = new Map<string, number>(), me = (await get('me', tokens.ira)).me!;
    const judge = async (a: { brain: { version: number }; scan: { title: string; els: { id: string }[] } }) => {
      if (a.brain.version !== 5) return { drafts: [], rejected: 0, usage: { input: 100, output: 10, usd: .001 } };
      const n = (seen.get(a.scan.title) ?? 0) + 1; seen.set(a.scan.title, n); return { drafts: [{ targets: [a.scan.els[n === 2 ? 1 : 0].id] } as never], rejected: 0, usage: { input: 100, output: 10, usd: .001 } };
    };
    expect(rows.length).toBeGreaterThanOrEqual(10); expect(await tr.exam(me, 5, judge)).toEqual({ passed: true }); expect(tr.examRunning()).toBeNull();
    expect((await sql<{ n: number }>("select count(*)::int as n from usage where what='exam'"))[0].n).toBe(rows.length * 6); expect((await get('versions', tokens.ira)).items.find(v => v.n === 5)!.exam!.ai).toMatchObject({ tasks: rows.length * 2, rejected: 0 });
  });
  it('удаление анализа и отзыв согласия помечают версию', async () => {
    const [{ run_id }] = await sql<{ run_id: string }>('select e.run_id from set_items i join examples e on e.id=i.example_id limit 1'); await runs.removeRun(run_id); const tainted = async () => (await get('versions', tokens.ira)).items.find(v => v.n === 2)!.tainted; expect(await tainted()).toBeGreaterThan(0); expect((await get('overview', tokens.owner)).alerts.some(a => a.text.startsWith('Версия 2 училась'))).toBe(true);
    await tr.setConsent(false); const c = await get('consents', tokens.owner); expect(c.excluded).toBe(c.examples); expect(c.versions).toEqual([2]); expect((await get('training', tokens.ira)).next.to).toBe('/privacy'); await tr.setConsent(true);
  });
  it('журнал и согласия нельзя переписать', async () => { await expect(sql("update journal set action='x'")).rejects.toThrow('нельзя'); await expect(sql('delete from journal')).rejects.toThrow('нельзя'); await expect(sql('update consents set allowed=true')).rejects.toThrow('нельзя'); expect((await get('journal', tokens.ada, 'q=выпущена')).map(j => j.who)).toEqual(['Ася']); expect(await get('journal', tokens.ada, 'q=%25')).not.toHaveLength(0); });
});
describe('база знаний', () => {
  const f = { rule: 'price', text: 'В Польше ждут цену с налогом', country: 'Польша', sourceName: 'Учебный источник', sourceUrl: 'https://source.example/a', validUntil: '2099-01-01' };
  it('факт без источника и срока не сохранить, свой факт утверждает другой', async () => {
    await expect(post('fact-add', tokens.eva, { ...f, sourceUrl: 'javascript:alert(1)' })).rejects.toThrow(); await expect(post('fact-add', tokens.eva, { ...f, validUntil: '2020-01-01' })).rejects.toThrow('будущем'); await post('fact-add', tokens.eva, f); expect(await tr.facts()).toHaveLength(0);
    const [x] = (await get('facts', tokens.ed)).items; await expect(post('fact-approve', tokens.eva, { id: x.id })).rejects.toThrow('другой'); await post('fact-approve', tokens.ed, { id: x.id }); expect((await tr.facts())[0].text).toBe(f.text); await sql("update facts set valid_until='2020-01-01'"); expect(await tr.facts()).toHaveLength(0);
  });
});
it('поддержка не видит названий, а сайт определяется по владельцу', async () => {
  const sam = { ...(await get('team', tokens.owner)).find(m => m.login === 'sam')! }; await post('member-set', tokens.owner, { id: sam.id, role: 'support', active: true }); const { data } = await post('member-reset', tokens.owner, { id: sam.id }), p = (data as { password: string }).password, t = (await post('login', undefined, { login: 'sam', password: p })).token!; await post('password', t, { was: p, now: PASS });
  const r = await get('runs', t); expect(r.length).toBeGreaterThan(20); expect(r.every(x => x.title === null)).toBe(true);
  expect(['https://www.shop.site.com/a', 'https://site.co.uk', 'https://a.site.co.uk', 'https://one.tilda.ws', 'https://site.pl/x'].map(tr.siteOf)).toEqual(['site.com', 'site.co.uk', 'site.co.uk', 'one.tilda.ws', 'site.pl']);
});
it('обзор и следующий шаг открываются каждой роли', async () => { for (const t of [tokens.owner, tokens.eva, tokens.ira]) { const o = await get('overview', t); expect(o.next.title).toBeTruthy(); expect(o.days).toHaveLength(14); } });
void (0 as unknown as Me);
