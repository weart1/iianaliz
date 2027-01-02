import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { brief } from '../src/engine/brief';
import { closeBrowser } from '../src/engine/capture';
import { copyOf, known } from '../src/engine/creative';
import { DEMO_PROFILE } from '../src/engine/demo';
import { DEMO_CREATIVE } from '../src/engine/demo-creative';
import { DEMO_PATH } from '../src/engine/demo-path';
import { adItems, measureLink, pageDrafts, pathOf } from '../src/engine/path';
import { together } from '../src/engine/spots';
import type { CreativeInput, El, Run, Scan } from '../src/engine/types';

const ad = () => structuredClone(DEMO_CREATIVE.raw), raw = () => structuredClone(DEMO_PATH.raw), input = DEMO_CREATIVE.input, P = DEMO_PROFILE;
let n = 0; const el = (p: Partial<El>): El => ({ id: `e${++n}`, block: 'b1', tag: 'p', text: '', size: 16, weight: 400, role: 'text', contrast: 12, color: '#111111', bg: '#ffffff', filled: false, type: '', name: '', required: false, form: '', nav: false, fixed: false, x: 0, y: 0, w: 300, h: 40, ...p }) as El;
const page = (els: El[]): Scan => ({ w: 390, h: 2000, view: 780, title: '', text: els.map(e => e.text).join(' '), blocks: [{ id: 'b1', tag: 'section', name: 'Block', text: '', x: 0, y: 0, w: 390, h: 2000 }], els, overlay: null, progress: false }) as Scan;
const says = (text: string): CreativeInput => ({ ...input, text }), failed = (i: CreativeInput, s: Scan) => measureLink(ad(), i, [s]).checks.filter(c => !c.ok).map(c => c.rule);

it('находит цену и скидку, которых нет на странице, и не ругается на другую запись числа', () => {
  const s = page([el({ role: 'h1', text: 'Fresh coffee every month' }), el({ text: 'From $1,200.00 a year' })]);
  expect(failed(says('Get 20% off your first bag'), s)).toEqual(['link-price']); expect(failed(says('Only $1200 a year'), s)).toEqual([]); expect(failed(says('Only €1200 a year'), s)).toEqual([]);
  const d = measureLink(ad(), says('Get 20% off your first bag'), [s]).draft!.draft; expect(d.title).toContain('20%'); expect(d.patch[0]).toMatchObject({ op: 'insert', value: 'Get 20% off your first bag' }); expect(measureLink(ad(), says(''), [s]).checks.map(c => c.rule)).not.toContain('link-price');
});
it('замечает другой язык и отсутствие слов рекламы', () => {
  expect(failed(says(''), page([el({ role: 'h1', text: 'Свежий кофе в зёрнах каждый месяц с доставкой' })]))).toEqual(['link-lang']); expect(failed(says(''), page([el({ role: 'h1', text: 'We help teams plan projects' })]))).toEqual(['link-words']);
});
it('правка страницы: цитата дословная, числа рекламы на страницу не попадают', () => {
  const h = el({ role: 'h1', text: 'A world where every morning begins differently' }), t = el({ text: 'We believe that true taste is born from attention to detail and love for the craft.' }), s = page([h, t]), r = raw();
  expect(pageDrafts(r, ad(), input, [s], P).map(x => x.draft.targets[0])).toEqual([h.id, t.id]); expect(pageDrafts(r, ad(), input, [s], P)[0].draft.evidence[0][1]).toContain('roasted the day we ship');
  r.page_fixes[0].new_text = 'Coffee with 30% off'; r.page_fixes[1].quote = 'Words that are not on the page'; expect(pageDrafts(r, ad(), input, [s], P)).toEqual([]);
  const made = raw(); made.page_fixes[0].ad_says = 'The ad never said this'; expect(pageDrafts(made, ad(), input, [s], P)[0].draft.evidence).toEqual([]);
});
it('измеренное сильнее мнения, личное и выдуманное не проходит', () => {
  const s = page([el({ role: 'h1', text: 'Fresh coffee' })]), i = says('Get 20% off'), r = raw(); r.links.offer.value = 5; r.links.tone.value = 99; r.links.look.value = 0; r.links.proof.page_says = 'Trusted by 9000 people'; r.journey.reverse(); r.audience_gap = 'The page is for diabetics'; r.ad_fixes[0].new_text = 'Save 70%';
  const { path: p } = pathOf(r, ad(), i, 'landing', [s], P, measureLink(ad(), i, [s]).checks), v = Object.fromEntries(p.threads.map(t => [t.id, t])); expect(v.offer.value).toBe(2); expect(v.tone.value).toBe(5); expect(v.look.value).toBe(0); expect(v.proof.page).toBe(''); expect(p.gap).toBe(''); expect(p.journey.map(j => j.stage)).toEqual(['ad', 'click', 'first_screen', 'next_step']);
  expect(adItems(r, ad(), i, [s], P, [{ w: 1080, h: 1350 }])).toEqual([]); expect(together([{ ...v.offer, value: 4 }, { ...v.look, value: 0 }])).toBe(80); expect(together([])).toBe(0);
});
it('текст рядом с рекламой: длину считаем сами, чужие числа убираем', () => {
  const c = ad().copy, k = known('Nord Coffee', P); c.better.text = 'Rated 4.9 by our customers'; c.options[0].text = 'x'.repeat(400); const long = 'Coffee for your mornings. '.repeat(8).trim(), v = copyOf(c, says(long), k);
  expect(v.better).toBeNull(); expect(v.options).toHaveLength(2); expect(v.issues[0]).toContain(`Yours has ${long.length}`); expect(copyOf(ad().copy, says(''), k).issues).toEqual([]); expect(copyOf(ad().copy, { ...input, spot: 'story' }, k).better!.headline).toBe('');
});
it('учебные тексты укладываются в длину площадки', () => { for (const c of [ad().copy, raw().copy]) for (const x of [c.better, ...c.options]) { expect(x.text.length, x.text).toBeLessThanOrEqual(125); expect(x.headline.length, x.headline).toBeLessThanOrEqual(27); } });

// Настоящий путь: загрузка, браузер, три запроса к подставному Claude, отчёт и повтор.
let dir = '', srv: Server, asked: string[] = [], joint: any, mute = false, m: typeof import('../src/server/runs'), c: typeof import('../src/server/creatives'); // eslint-disable-line
beforeAll(async () => {
  srv = createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => {
    const r = JSON.parse(b), keys = Object.keys(r.output_config.format.schema.properties), what = keys.includes('links') ? 'joint' : keys.includes('marks') ? 'ad' : 'page'; asked.push(what); if (what === 'joint') joint = r; const no = what === 'joint' && mute;
    s.writeHead(no ? 400 : 200, { 'content-type': 'application/json' }); s.end(JSON.stringify(no ? { type: 'error', error: { type: 'invalid_request_error', message: 'нет' } } : { id: 'm', type: 'message', role: 'assistant', model: r.model, content: [{ type: 'text', text: JSON.stringify(what === 'joint' ? raw() : what === 'ad' ? ad() : { advice: [] }) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1000 } }));
  }); });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', r)); process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-path-')); process.env.DATA_DIR = dir; process.env.DB_MEMORY = '1'; delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY; m = await import('../src/server/runs'); c = await import('../src/server/creatives');
});
afterAll(async () => { await closeBrowser(); srv.close(); delete process.env.ANTHROPIC_BASE_URL; delete process.env.ANTHROPIC_API_KEY; await rm(dir, { recursive: true, force: true }); });
const done = async (id: string): Promise<Run> => { for (;;) { const r = (await m.getRun(id))!; if (r.state === 'done' || r.state === 'failed') return r; await new Promise(f => setTimeout(f, 50)); } };
const start = async (to: string, url: string) => { const f = new FormData(); f.set('meta', JSON.stringify({ spot: 'feed', video: false, text: 'Fresh coffee', title: '', frames: [{ w: 1080, h: 1350 }], page: { to, url, device: 'phone' } })); f.append('file', new Blob([new Uint8Array(await readFile(DEMO_CREATIVE.file))]), 'a.webp'); return c.createCreative(new Request('http://x/api/creatives', { method: 'POST', body: f })); };

it('учебный путь собирается без ключа и без запросов к Claude', async () => {
  const r = await done(await c.demoPath()), x = r.result!; expect(r.error).toBeNull(); expect(r.kind).toBe('path'); expect(asked).toEqual([]); expect(x.screens.map(s => s.side)).toEqual(['ad', 'page']); expect(x.path!.threads).toHaveLength(7); expect(x.findings[0].rule).toBe('link-ai'); expect(x.findings.map(f => f.n)).toEqual(x.findings.map((_, i) => i + 1)); expect(new Set(x.findings.map(f => f.id)).size).toBe(x.findings.length);
  expect(x.findings.filter(f => f.rule.startsWith('link-'))).toHaveLength(3); expect(x.findings.some(f => f.rule === 'headline')).toBe(false); expect(new Set(x.checks.map(k => k.side))).toEqual(new Set(['ad', 'page', 'link']));
  for (const f of x.findings) { await access(path.join(dir, 'shots', r.id, f.before.file)); if (f.after) await access(path.join(dir, 'shots', r.id, f.after.file)); }
  const t = brief(r, x.findings); for (const s of ['## Changes on the landing page', '## Changes in the ad', '## Text next to the ad', 'Start with: the landing page']) expect(t).toContain(s); expect(t).not.toMatch(/undefined|null|NaN/);
}, 60_000);
it('свой квиз и онбординг: три взгляда, повтор хранит файлы, сбой не молчит', async () => {
  process.env.ANTHROPIC_API_KEY = 'test'; const q = 'https://demo.iianaliz.local/quiz.html', r = await done(await start('quiz', q)), x = r.result!; expect(r.error).toBeNull(); expect(asked.sort()).toEqual(['ad', 'joint', 'page']); expect(x.usage!.input).toBe(3000); expect(x.screens.filter(s => s.side === 'page').length).toBeGreaterThan(3); expect(r.title).toContain('demo.iianaliz.local');
  const body = JSON.stringify(joint.messages); expect(joint.messages[0].content.filter((k: { type: string }) => k.type === 'image')).toHaveLength(2); expect(body).toContain('\\"leads_to\\":\\"quiz\\"'); expect(body).toContain('Fresh coffee');
  asked = []; const l = await done(await start('landing', DEMO_PATH.url)); expect(l.error).toBeNull(); expect(asked.sort()).toEqual(['ad', 'joint', 'page']); expect(l.result!.ai).toBe('ok'); expect(l.result!.usage!.input).toBe(3000);
  const o = await done(await start('onboarding', q)); expect(o.state).toBe('done'); expect(o.result!.path!.to).toBe('onboarding'); expect(o.result!.notes.join()).toContain('asks for contact');
  const s = (await done(await start('onboarding', 'https://demo.iianaliz.local/onboarding.html'))).result!; expect(s.screens.map(k => k.title)).toEqual(['Ad', 'Start', 'Screen 2', 'Question 1', 'Sign-up or payment']); expect(s.findings.some(f => f.rule === 'quiz-contact')).toBe(false); expect([...s.findings.map(f => f.title), ...s.checks.map(k => k.name)].join()).not.toMatch(/quiz/);
  mute = true; expect(await m.retryRun(r.id)).toBe(r.id); const bad = await done(r.id); expect(bad.state).toBe('failed'); expect(bad.error).toContain('pages were not used up'); mute = false; await m.retryRun(r.id); expect((await done(r.id)).state).toBe('done');
}, 90_000);
it('чужой и сломанный адрес не принимает', async () => { await expect(start('landing', 'http://127.0.0.1/')).rejects.toThrow(); await expect(start('shop', 'https://demo.iianaliz.local/quiz.html')).rejects.toThrow(); });
