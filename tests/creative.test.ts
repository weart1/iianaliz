import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { boxIn, measure, shape, type Raw } from '../src/engine/creative';
import { brief } from '../src/engine/brief';
import { DEMO_PROFILE } from '../src/engine/demo';
import { DEMO_CREATIVE } from '../src/engine/demo-creative';
import { ageText, score, spendText } from '../src/engine/spots';
import type { CreativeInput, Run } from '../src/engine/types';

const S = [{ w: 1080, h: 1350 }], raw = (): Raw => structuredClone(DEMO_CREATIVE.raw), input = DEMO_CREATIVE.input;

it('рамку за краем обрезает, пустую и чужую отбрасывает', () => {
  expect(boxIn({ frame: 0, x: -50, y: 1300, w: 200, h: 200 }, S)).toEqual({ at: 0, x: 0, y: 1300, w: 150, h: 50 });
  expect(boxIn({ frame: 3, x: 0, y: 0, w: 99, h: 99 }, S)).toBeNull(); expect(boxIn({ frame: 0, x: 5000, y: 0, w: 99, h: 99 }, S)).toBeNull(); expect(boxIn({ frame: 0, x: NaN, y: 0, w: 99, h: 99 }, S)).toBeNull();
});
it('измеряет форму, размер, мелкий текст и места под кнопками', () => {
  const failed = (i: CreativeInput, s = S) => measure(raw(), i, s).checks.filter(c => !c.ok).map(c => c.rule);
  expect(failed(input)).toEqual(['c-read']); expect(failed({ ...input, spot: 'youtube' })).toEqual(['c-shape']); expect(failed({ ...input, frames: [{ w: 540, h: 675 }] })).toContain('c-size');
  expect(failed({ ...input, spot: 'story', frames: [{ w: 1080, h: 1920 }] }, [{ w: 1080, h: 1920 }])).toContain('c-safe'); expect(failed({ ...input, spot: 'feed', frames: [{ w: 1080, h: 1200 }] })).not.toContain('c-shape');
});
it('не пропускает выдуманные числа и обращение по личному', () => {
  const r = raw(); r.advice[1].new_text = 'Fresh coffee, 40% off'; r.advice[2].new_text = 'Coffee for diabetics'; r.variants[0].headline = '9 of 10 people love it'; r.audience.interests.push('Christian holidays'); r.audience.ages.a35 = 99; r.marks.trust.value = -4;
  const v = shape(r, input, DEMO_PROFILE, S); expect(v.items.map(i => i.title)).toEqual(['There is no coffee in a coffee ad']); expect(v.rejected).toBe(2); expect(v.creative.variants).toHaveLength(2); expect(v.creative.audience.interests).toHaveLength(4); expect(v.creative.audience.ages[2]).toBe(3); expect(v.creative.marks[4].value).toBe(1);
  expect(shape(raw(), input, { ...DEMO_PROFILE, audience: '' }, S).creative.match.level).toBe('unknown');
});
it('коротко называет возраст и покупательную способность', () => {
  expect(ageText([1, 2, 3, 2, 1, 0])).toBe('25–54'); expect(ageText([0, 0, 0, 1, 2, 3])).toBe('55+'); expect(ageText([3, 0, 0, 0, 0, 0])).toBe('18–24'); expect(ageText([0, 0, 0, 0, 0, 0])).toBe('No clear age'); expect(ageText([3, 0, 0, 3, 0, 0])).toBe('18–24, 45–54');
  expect(spendText([1, 2])).toBe('Middle to upper middle'); expect(spendText([3, 3])).toBe('High'); expect(score([{ name: '', value: 5, why: '' }, { name: '', value: 1, why: '' }])).toBe(60);
});

// Дальше настоящий путь: загрузка, очередь, запрос к подставному Claude, отчёт, повтор и удаление.
let dir = '', srv: Server, sent: any, answer: Raw | null = raw(), m: typeof import('../src/server/runs'), c: typeof import('../src/server/creatives'); // eslint-disable-line
beforeAll(async () => {
  srv = createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => { sent = JSON.parse(b); s.writeHead(answer ? 200 : 400, { 'content-type': 'application/json' }); s.end(JSON.stringify(answer ? { id: 'm', type: 'message', role: 'assistant', model: sent.model, content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 3000, output_tokens: 1000 } } : { type: 'error', error: { type: 'invalid_request_error', message: 'нет' } })); }); });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r)); process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-cr-')); process.env.DATA_DIR = dir; process.env.DB_MEMORY = '1'; delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; m = await import('../src/server/runs'); c = await import('../src/server/creatives');
});
afterAll(async () => { srv.close(); delete process.env.ANTHROPIC_BASE_URL; delete process.env.ANTHROPIC_API_KEY; await rm(dir, { recursive: true, force: true }); });
const done = async (id: string): Promise<Run> => { for (;;) { const r = (await m.getRun(id))!; if (r.state === 'done' || r.state === 'failed') return r; await new Promise(f => setTimeout(f, 50)); } };
const upload = (files: Buffer[], meta: object) => { const f = new FormData(); f.set('meta', JSON.stringify(meta)); files.forEach(b => f.append('file', new Blob([new Uint8Array(b)]), 'a.jpg')); return new Request('http://x/api/creatives', { method: 'POST', body: f }); };
const meta = { spot: 'feed', video: false, text: 'Fresh coffee', title: 'Spring ad', frames: [{ w: 1080, h: 1350 }] };

it('учебный креатив работает без ключа Claude, свой честно отказывает', async () => {
  const r = await done(await c.demoCreative()); expect(r.state).toBe('done'); expect(r.result!.findings).toHaveLength(4); for (const f of r.result!.findings) await access(path.join(dir, 'shots', r.id, f.before.file));
  const t = brief(r, r.result!.findings); expect(t).toContain('Who the current version attracts'); expect(t).toContain('25–54'); expect(t).not.toContain('Claude Code');
  await expect(c.createCreative(upload([await readFile(DEMO_CREATIVE.file)], meta))).rejects.toThrow('needs a Claude key');
});
it('принимает файл, спрашивает Claude и строит отчёт', async () => {
  process.env.ANTHROPIC_API_KEY = 'test'; const jpg = await sharp(await readFile(DEMO_CREATIVE.file)).jpeg().toBuffer(), id = await c.createCreative(upload([jpg], meta)), r = await done(id);
  expect(r.error).toBeNull(); expect(r.title).toBe('Spring ad'); expect(r.result!.usage!.usd).toBeCloseTo(.032); expect(sent.messages[0].content.filter((x: { type: string }) => x.type === 'image')).toHaveLength(1); expect(JSON.stringify(sent.messages)).toContain('1080x1350');
  expect(await m.decide(id, r.result!.findings[0].id, 'accepted', null)).toBe(true); expect(await m.retryRun(id)).toBe(id); expect((await done(id)).state).toBe('done');
  answer = null; await m.retryRun(id); const bad = await done(id); expect(bad.state).toBe('failed'); expect(bad.error).toContain('Claude did not respond'); answer = raw();
  expect(await m.removeRun(id)).toBe(true); await expect(access(path.join(dir, 'shots', id))).rejects.toThrow();
});
it('не принимает мусор вместо картинки', async () => {
  await expect(c.createCreative(upload([Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"/>')], meta))).rejects.toThrow('could not open'); await expect(c.createCreative(upload([], meta))).rejects.toThrow('Add a picture'); await expect(c.createCreative(upload([await sharp({ create: { width: 40, height: 40, channels: 3, background: '#fff' } }).png().toBuffer()], meta))).rejects.toThrow('too small');
});
