// Собирает витрину в out/showcase: прогоняет движок на учебных страницах и кладёт рядом те же экраны, что и в продукте.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { analyze } from '../src/engine/analyze';
import { buildCreative, frameFile } from '../src/engine/creative';
import { DEMO_CREATIVE } from '../src/engine/demo-creative';
import { DEMO_PATH } from '../src/engine/demo-path';
import { runPath } from '../src/server/creatives';
import { closeBrowser } from '../src/engine/capture';
import { DEMOS, DEMO_PROFILE } from '../src/engine/demo';
import type { PageKind, Run } from '../src/engine/types';
import type { Snap } from '../src/engine/replay';
import { school } from './school';

async function main() {
  const out = path.resolve('out/showcase'); await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  const made = await Promise.all((['landing', 'quiz', 'funnel'] as PageKind[]).map(async (k): Promise<{ run: Run; snaps: Snap[] }> => { const snaps: Snap[] = []; return { snaps, run: { ...DEMOS[k], id: k, profile: DEMO_PROFILE, state: 'done', stage: '', error: null, demo: true, createdAt: new Date().toISOString(), result: await analyze(DEMOS[k], DEMO_PROFILE, { dir: path.join(out, 'shots', k), onSnap: s => { snaps.push(s); } }) } }; })), admin = await school(made), ad = path.join(out, 'shots/creative'), pic = await readFile(DEMO_CREATIVE.file); await mkdir(ad, { recursive: true }); await writeFile(path.join(ad, frameFile(0)), pic);
  const runs: Run[] = [...made.map(m => m.run), { id: 'creative', kind: 'creative', device: 'phone', title: DEMO_CREATIVE.title, steps: [], profile: DEMO_PROFILE, state: 'done', stage: '', error: null, demo: true, createdAt: new Date().toISOString(), result: await buildCreative(DEMO_CREATIVE.raw, [pic], DEMO_CREATIVE.input, DEMO_PROFILE, ad) }], both = path.join(out, 'shots/path'), step = { title: 'Landing page', url: DEMO_PATH.url, visits: null }; await mkdir(both, { recursive: true }); await writeFile(path.join(both, frameFile(0)), pic);
  runs.push({ id: 'path', kind: 'path', device: 'phone', title: DEMO_PATH.title, steps: [step], profile: DEMO_PROFILE, state: 'done', stage: '', error: null, demo: true, createdAt: new Date().toISOString(), result: await runPath(both, { ...DEMO_CREATIVE.input, to: 'landing' }, { url: step.url, device: 'phone', title: DEMO_PATH.title }, DEMO_PROFILE, true, {}) });
  await closeBrowser();
  await build({ entryPoints: ['src/ui/showcase.tsx'], outfile: path.join(out, 'app.js'), bundle: true, minify: true, format: 'iife', target: 'es2022', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'none' });
  const css = (await Promise.all(['tokens', 'base', 'app', 'admin'].map(f => readFile(`src/ui/${f}.css`, 'utf8')))).join('\n').replaceAll('url(/fonts/', 'url(fonts/');
  await writeFile(path.join(out, 'app.css'), css); await cp('public/fonts', path.join(out, 'fonts'), { recursive: true });
  const data = JSON.stringify({ runs, profile: DEMO_PROFILE, admin }).replaceAll('<', '\\u003c');
  await writeFile(path.join(out, 'index.html'), `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>Upvertly: demo</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="claude:search" content="Витрина платформы анализа: разбор лендинга, квиза и воронки. Снимок проблемного блока, исправленный вариант рядом, что убрать, на что заменить и почему. Админка и дообучение: проверка советов, экзамен версий, выпуск. Данные учебные."><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script type="application/json" id="data">${data}</script><script src="app.js"></script></body></html>`);
  console.log('Готово:', out);
}
main().catch(e => { console.error(e); process.exit(1); });
