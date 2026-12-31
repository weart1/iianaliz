import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Run } from '../src/engine/types';

// База в памяти и настоящий движок: проверяем путь от запуска до решения по совету.
type M = typeof import('../src/server/runs'); let m: M, sql: typeof import('../src/server/db').sql, dir = '';
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-db-')); process.env.DATA_DIR = dir; process.env.DB_MEMORY = '1'; delete process.env.DATABASE_URL; m = await import('../src/server/runs'); ({ sql } = await import('../src/server/db')); });
afterAll(async () => { await (await import('../src/engine/capture')).closeBrowser(); await rm(dir, { recursive: true, force: true }); });
const done = async (id: string): Promise<Run> => { for (;;) { const r = (await m.getRun(id))!; if (r.state === 'done' || r.state === 'failed') return r; await new Promise(f => setTimeout(f, 100)); } };

it('проводит разбор, хранит решения и удаляет снимки', async () => {
  const id = await m.createDemo('landing'), r = await done(id), f = r.result!.findings[0]; expect(r.state).toBe('done'); await access(path.join(dir, 'shots', id, f.before.file));
  expect(await m.decide(id, f.id, 'accepted', null)).toBe(true); expect(await m.decide(id, f.id, 'dismissed', 'Не в нашем стиле')).toBe(true); expect(await m.decide(id, 'нет', 'accepted', null)).toBe(false);
  expect((await m.getRun(id))!.result!.findings[0].status).toBe('dismissed'); expect((await m.listRuns())[0].result!.findings[0].status).toBe('dismissed');
  expect(await sql('select status, reason from decisions order by id')).toEqual([{ status: 'accepted', reason: null }, { status: 'dismissed', reason: 'Не в нашем стиле' }]);
  expect(await m.removeRun(id)).toBe(true); expect(await m.getRun(id)).toBeNull(); await expect(access(path.join(dir, 'shots', id))).rejects.toThrow();
});
it('после сбоя сервера доводит начатый разбор до конца', async () => {
  await m.getProfile(); await sql("insert into runs(id,project_id,kind,device,title,steps,profile,state,stage) values ('beef','main','landing','phone','Прерван','[{\"title\":\"\",\"url\":\"https://demo.iianaliz.local/landing.html\",\"visits\":null}]','{}','running','Готовим браузер')");
  await m.resume(); expect((await done('beef')).state).toBe('done');
});
it('понятно объясняет, почему страница не открылась', async () => { const id = await m.createRun({ kind: 'landing', device: 'phone', title: '', steps: [{ title: '', url: 'https://demo.iianaliz.local/', visits: null }] }), r = await done(id); expect(r.state).toBe('failed'); expect(r.error).toContain('404'); });
it('старый разбор не меняется вместе с профилем', async () => { const p = await m.getProfile(); await m.saveProfile({ ...p, product: 'Чай' }); expect((await m.getProfile()).product).toBe('Чай'); expect((await m.getRun('beef'))!.profile.product).toBeUndefined(); });
it('переводит страну и язык в профилях, заполненных на русском', async () => {
  const p = await m.getProfile(); await m.saveProfile({ ...p, country: 'США', language: 'Английский', product: 'Чай' }); for (const q of (await readFile('migrations/007_english.sql', 'utf8')).split(';\n').filter(q => q.trim())) await sql(q);
  expect(await m.getProfile()).toMatchObject({ country: 'United States', language: 'English', product: 'Чай' });
});
