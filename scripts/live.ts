// Живая проверка: по одному анализу каждого раздела с настоящим Claude. Тратит деньги, около доллара. Запуск: npx tsx scripts/live.ts [разделы]
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

async function main() {
  const dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-live-')); Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1' }); delete process.env.DATABASE_URL; delete process.env.APP_HOST;
  const m = await import('../src/server/runs'), c = await import('../src/server/creatives'), { DEMO_PROFILE } = await import('../src/engine/demo'), { closeBrowser } = await import('../src/engine/capture'), L = 'https://demo.iianaliz.local/';
  await m.saveProfile({ ...DEMO_PROFILE }); const ad = await readFile('public/demo/creative.webp'), base = { spot: 'feed' as const, text: 'Start your day right. Learn more at Nord Coffee.', about: '', title: '' };
  const page = (kind: 'landing' | 'quiz' | 'funnel', ...u: string[]) => m.createRun({ kind, device: 'phone', title: kind, steps: u.map(x => ({ title: '', url: L + x, visits: null })) });
  const both = (to: 'landing' | 'onboarding', file: string) => c.creativeFrom([ad], { ...base, page: { to, url: L + file, device: 'phone' } }, 'main');
  const all: Record<string, () => Promise<string>> = { landing: () => page('landing', 'landing.html'), funnel: () => page('funnel', 'product.html', 'cart.html'), quiz: () => page('quiz', 'quiz.html'), creative: () => c.creativeFrom([ad], base, 'main'), onboarding: () => both('onboarding', 'onboarding.html'), path: () => both('landing', 'landing.html') };
  for (const k of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(all)) {
    const t = Date.now(), id = await all[k](); let r = (await m.getRun(id))!; while (r.state === 'queued' || r.state === 'running') { await new Promise(f => setTimeout(f, 500)); r = (await m.getRun(id))!; }
    const x = r.result; console.log(`\n=== ${k}: ${r.state}, Claude: ${x?.ai ?? ''}, ${Math.round((Date.now() - t) / 1000)} с, $${x?.usage?.usd.toFixed(3) ?? '0'} (${x?.usage?.input ?? 0} + ${x?.usage?.output ?? 0}) ${r.error ?? ''}`); if (x?.path) console.log('  путь:', JSON.stringify(x.path).slice(0, 400));
    for (const f of x?.findings.filter(f => f.by === 'ai') ?? []) console.log(`  [${f.level}] ${f.screen}: ${f.title}\n     ${f.remove} → ${f.replace}`);
  }
  await closeBrowser(); process.exit(0);
}
void main();
