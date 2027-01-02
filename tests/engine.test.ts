import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { Live, closeBrowser, openContext, paints } from '../src/engine/capture';
import { DEMOS, DEMO_PROFILE } from '../src/engine/demo';
import type { PageKind as Kind, Result, Shot } from '../src/engine/types';

// Настоящий браузер на учебных страницах: проверяем не только список советов, но и сами снимки.
let dir = ''; const got = {} as Record<Kind, Result>;
beforeAll(async () => { dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-')); await Promise.all((['landing', 'quiz', 'funnel'] as Kind[]).map(async k => { got[k] = await analyze(DEMOS[k], DEMO_PROFILE, { dir: path.join(dir, k) }); })); }, 90_000);
afterAll(async () => { await closeBrowser(); await rm(dir, { recursive: true, force: true }); });

const has = (k: Kind) => got[k].findings.map(f => f.rule);
const diff = async (k: Kind, a: Shot, b: Shot) => { const [x, y] = await Promise.all([a, b].map(async s => sharp(await readFile(path.join(dir, k, s.file))).resize(120, 120, { fit: 'fill' }).greyscale().raw().toBuffer())); return x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) / x.length; };

it('находит намеренные ошибки лендинга', () => expect(has('landing').sort()).toEqual(['button-text', 'contrast', 'first-action', 'form', 'headline', 'one-action', 'overlay', 'price', 'trust', 'urgency', 'wall']));
it('проходит квиз до контактов и останавливается', () => { expect(got.quiz.screens).toHaveLength(11); expect(got.quiz.screens.at(-1)!.role).toBe('contact'); expect(has('quiz').sort()).toEqual(['quiz-contact', 'quiz-options', 'quiz-private', 'quiz-progress', 'quiz-time', 'quiz-twins']); });
it('в воронке первым стоит совет по слабому шагу', () => { expect(got.funnel.findings[0]).toMatchObject({ screen: 2, rule: 'delivery' }); expect(has('funnel')).toEqual(expect.arrayContaining(['account', 'promo', 'promise', 'tap'])); expect(got.funnel.screens).toHaveLength(5); });
it('на каждом снимке «Как лучше» видно изменение', async () => {
  for (const k of ['landing', 'quiz', 'funnel'] as Kind[]) for (const f of got[k].findings) { expect(f.after, f.rule).not.toBeNull(); expect(await diff(k, f.before, f.after!), `${k} ${f.rule}`).toBeGreaterThan(.15); }
});
it('рамки не выходят за снимок', () => { for (const r of Object.values(got)) for (const f of r.findings) for (const s of [f.before, f.after!]) { if (s === f.before) expect(s.marks.length, f.rule).toBeGreaterThan(0); for (const m of s.marks) { expect(m.x).toBeGreaterThanOrEqual(0); expect(m.y + m.h).toBeLessThanOrEqual(s.h + 1); expect(m.x + m.w).toBeLessThanOrEqual(s.w + 1); } } });
it('не принимает вкладки, значки и примеры кода за призывы к действию', async () => {
  const ctx = await openContext('phone'), page = await ctx.newPage(), live = new Live(page, dir, 'phone');
  await page.setContent('<h1>Свежий кофе в зёрнах</h1><a href="#" style="display:block;padding:20px;background:#111;color:#fff">Выбрать кофе</a><div role="tablist"><button role="tab">Один</button><button role="tab">Два</button><button role="tab">Три</button></div><button style="height:20px"><svg width="16" height="16"></svg><span style="position:absolute;width:1px;height:1px;overflow:hidden">Поиск</span></button><pre><button>createServer</button></pre>');
  const s = await live.scan(); await ctx.close(); expect(s.els.filter(e => e.role === 'action').map(e => e.text)).toEqual(['Выбрать кофе']);
});
it('берёт цвет у самого текста, а не у обёртки, и не судит о тексте поверх картинки', async () => {
  const ctx = await openContext('phone'), page = await ctx.newPage(), live = new Live(page, dir, 'phone');
  await page.setContent('<h1>Свежий кофе в зёрнах</h1><a href="#" style="display:block;padding:20px;background:#fff;color:#ddd"><span style="color:#111">Тёмный текст внутри</span></a><p style="color:#ccc">Бледное условие <b style="color:#ccc">доставки</b></p><div style="position:relative;height:120px"><div style="position:absolute;inset:0;background:#111"></div><p style="position:relative;color:#fff">Белый текст на подложке</p></div>');
  const s = await live.scan(), of = (t: string) => s.els.find(e => e.text.startsWith(t))!; await ctx.close();
  expect(of('Тёмный').color).toBe('#111111'); expect(of('Тёмный').contrast).toBeGreaterThan(10); expect(of('Бледное').contrast).toBeLessThan(2); expect(of('Белый').contrast).toBeNull();
});
it('номера идут по порядку', () => { for (const r of Object.values(got)) expect(r.findings.map(f => f.n)).toEqual(r.findings.map((_, i) => i + 1)); });
it('клиент видит советы только на английском', () => { for (const r of Object.values(got)) expect(JSON.stringify(r)).not.toMatch(/[а-яё]/i); });
it('на настоящих сайтах: видит первый экран внутри header, не путает карточки, обрезанное и скрытое', async () => {
  const ctx = await openContext('phone'), page = await ctx.newPage(), live = new Live(page, dir, 'phone'), btn = 'display:block;padding:14px;background:#111;color:#fff';
  await page.setContent(`<header style="height:600px"><nav style="height:50px"><a href="#" style="${btn}">Log in</a></nav><h1>Fresh <span aria-hidden="true">coffee beans</span><span style="position:absolute;width:1px;height:1px;overflow:hidden">Fresh coffee beans at your door every single month</span></h1><a href="#" style="${btn}">Get coffee</a></header>
    <a href="#m" style="position:absolute;top:-80px;${btn}">Skip to main content</a><a href="#" style="display:block;border:1px solid">Garlicky fried chicken sandwiches with honey mustard mayo and roasted carrots on the side</a>
    <div style="width:300px;overflow:hidden;position:relative;height:60px"><a href="#" style="position:absolute;left:290px;width:200px;${btn}">Next slide</a></div>`);
  const s = await live.scan(); await ctx.close(); expect(s.els.filter(e => e.role === 'action').map(e => [e.text, e.nav])).toEqual([['Log in', true], ['Get coffee', false]]); expect(s.els.find(e => e.role === 'h1')).toMatchObject({ text: 'Fresh coffee beans', nav: false });
});
it('сверяет бледный текст с пикселями снимка', () => {
  const W = 40, H = 20, px = (bg: number[], ink: number[]) => { const a = new Uint8Array(W * H * 3); for (let i = 0; i < W * H; i++) a.set(i % 9 ? bg : ink, i * 3); return a; }, b = { x: 0, y: 0, w: W, h: H }, e = { bg: '#ffffff', contrast: 1.6 };
  expect(paints(px([255, 255, 255], [204, 204, 204]), W, H, b, e)).toBe(true); expect(paints(px([20, 40, 90], [204, 204, 204]), W, H, b, e)).toBe(false); expect(paints(px([255, 255, 255], [10, 10, 10]), W, H, b, e)).toBe(false);
});
