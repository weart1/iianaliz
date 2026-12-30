// Собирает витрину в out/showcase: прогоняет движок на учебных страницах и кладёт рядом те же экраны, что и в продукте.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { analyze } from '../src/engine/analyze';
import { closeBrowser } from '../src/engine/capture';
import { DEMOS, DEMO_PROFILE } from '../src/engine/demo';
import type { Kind, Run } from '../src/engine/types';
import type { Snap } from '../src/engine/replay';
import { school } from './school';

async function main() {
  const out = path.resolve('out/showcase'); await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true });
  const made = await Promise.all((['landing', 'quiz', 'funnel'] as Kind[]).map(async (k): Promise<{ run: Run; snaps: Snap[] }> => { const snaps: Snap[] = []; return { snaps, run: { ...DEMOS[k], id: k, profile: DEMO_PROFILE, state: 'done', stage: '', error: null, demo: true, createdAt: new Date().toISOString(), result: await analyze(DEMOS[k], DEMO_PROFILE, { dir: path.join(out, 'shots', k), onSnap: s => { snaps.push(s); } }) } }; })), runs = made.map(m => m.run), admin = await school(made);
  await closeBrowser();
  await build({ entryPoints: ['src/ui/showcase.tsx'], outfile: path.join(out, 'app.js'), bundle: true, minify: true, format: 'iife', target: 'es2022', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'none' });
  const css = (await Promise.all(['tokens', 'base', 'app', 'admin'].map(f => readFile(`src/ui/${f}.css`, 'utf8')))).join('\n').replaceAll('url(/fonts/', 'url(fonts/');
  await writeFile(path.join(out, 'app.css'), css); await cp('public/fonts', path.join(out, 'fonts'), { recursive: true });
  const data = JSON.stringify({ runs, profile: DEMO_PROFILE, admin }).replaceAll('<', '\\u003c');
  await writeFile(path.join(out, 'index.html'), `<!DOCTYPE html>\n<html lang="ru"><head><meta charset="utf-8"><title>Анализ страниц: витрина</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="claude:search" content="Витрина платформы анализа: разбор лендинга, квиза и воронки. Снимок проблемного блока, исправленный вариант рядом, что убрать, на что заменить и почему. Админка и дообучение: проверка советов, экзамен версий, выпуск. Данные учебные."><link rel="stylesheet" href="app.css"></head><body><div id="root"></div><script type="application/json" id="data">${data}</script><script src="app.js"></script></body></html>`);
  console.log('Готово:', out);
}
main().catch(e => { console.error(e); process.exit(1); });
