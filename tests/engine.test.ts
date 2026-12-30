import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { closeBrowser } from '../src/engine/capture';
import { DEMOS, DEMO_PROFILE } from '../src/engine/demo';
import type { Kind, Result, Shot } from '../src/engine/types';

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
it('номера идут по порядку', () => { for (const r of Object.values(got)) expect(r.findings.map(f => f.n)).toEqual(r.findings.map((_, i) => i + 1)); });
