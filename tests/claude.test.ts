import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Run } from '../src/engine/types';
import { closeBrowser } from '../src/engine/capture';
import { PARAMS, trouble } from '../src/engine/claude';

// Подставной Runware: запоминает запросы и переписывает первую кнопку второго экрана.
type Req = { key?: string; all: string; body: { betas?: unknown; fallbacks?: unknown; model: string; system: string; output_config: { effort: string }; messages: { content: { type: string; text?: string }[] }[] } };
let dir = '', srv: Server, got: Req[] = [], broke = false, m: typeof import('../src/server/runs'), t: typeof import('../src/server/training');
const dataOf = (r: Req) => Object.assign({}, ...r.body.messages[0].content.filter(c => c.text?.startsWith('{')).map(c => JSON.parse(c.text!)));
beforeAll(async () => {
  srv = createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => {
    const r: Req = { key: q.headers.authorization, all: JSON.stringify(q.headers), body: JSON.parse(b) }; got.push(r); const e = dataOf(r).elements.filter((x: { role: string; screen?: number }) => x.role === 'action' && x.screen !== 0).at(-1), item = (id: string) => ({ element: id, certainty: 'inference', level: 'high', title: 'Say it plainly', quote: e.text, new_text: 'See the coffee', why: 'It helps', factor: 'none' });
    s.writeHead(broke ? 400 : 200, { 'content-type': 'application/json' }); s.end(JSON.stringify(broke ? { type: 'error', error: { type: 'invalid_request_error', message: 'Insufficient available balance' } } : { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: JSON.stringify({ advice: [item(e.id), item('99/e1')] }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1000 } }));
  }); });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r)); dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-cl-')); delete process.env.DATABASE_URL;
  Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1', RUNWARE_API_KEY: 'rw', ANTHROPIC_API_KEY: 'ant-secret', RUNWARE_BASE_URL: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` }); m = await import('../src/server/runs'); t = await import('../src/server/training');
});
afterAll(async () => { await closeBrowser(); srv.close(); for (const k of ['RUNWARE_API_KEY', 'RUNWARE_BASE_URL', 'ANTHROPIC_API_KEY']) delete process.env[k]; await rm(dir, { recursive: true, force: true }); });
const go = async (kind: 'quiz' | 'landing', p = 'main'): Promise<Run> => { const id = await m.createRun({ kind, device: 'phone', title: '', steps: [{ title: '', url: `https://demo.iianaliz.local/${kind}.html`, visits: null }] }, false, p); for (;;) { const r = (await m.getRun(id, p))!; if (r.state === 'done' || r.state === 'failed') return r; await new Promise(f => setTimeout(f, 50)); } };

it('квиз: один запрос через Runware со всеми экранами, совет встаёт на свой экран', async () => {
  const r = await go('quiz'); expect(r.error).toBeNull(); expect(got).toHaveLength(1); const [q] = got, d = dataOf(q); expect(q.key).toBe('Bearer rw'); expect(q.all).not.toContain('ant-secret'); expect(q.body.fallbacks).toBeUndefined(); expect(q.body.betas).toBeUndefined(); expect(q.body.system).toContain('Раздел: квиз'); expect(q.body.system).toContain(`не больше ${PARAMS.quiz.tips} советов`); expect(q.body.output_config.effort).toBe(PARAMS.quiz.effort);
  expect(new Set(d.elements.map((e: { screen: number }) => e.screen)).size).toBeGreaterThan(3); expect(d.client_feedback).toBeUndefined();
  const ai = r.result!.findings.filter(f => f.by === 'ai'); expect(ai).toHaveLength(1); expect(ai[0].screen).toBeGreaterThan(0); expect(r.result!.ai).toBe('ok'); expect(r.result!.usage!.usd).toBeCloseTo(.024);
}, 60_000);
it('решения клиента доходят до следующего анализа, но только в его продукте', async () => {
  const [old] = await m.listRuns(), [a, b] = old.result!.findings; await m.decide(old.id, a.id, 'accepted', null); await m.decide(old.id, b.id, 'dismissed', 'We do this on purpose'); await m.decide(old.id, a.id, 'done', null);
  const f = await t.feedbackOf('main'); expect(f).toHaveLength(2); expect(f.find(x => !x.useful)).toMatchObject({ advice: b.title, reason: 'We do this on purpose' }); expect(f.find(x => x.useful)!.advice).toBe(a.title); expect(await t.feedbackOf('other')).toEqual([]);
  got = []; await go('landing'); expect(dataOf(got[0]).client_feedback).toHaveLength(2); expect(got[0].body.system).toContain('client_feedback'); expect(got[0].body.system).toContain('Раздел: лендинг');
}, 60_000);
it('без денег на балансе анализ не падает, а владелец видит причину', async () => { expect(trouble()).toBeNull(); broke = true; const r = await go('landing'); expect(r.state).toBe('done'); expect(r.result!.ai).toBe('failed'); expect(trouble()!.text).toContain('закончились деньги'); broke = false; }, 60_000);
