import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Views } from '../admin/shared';
import { PLANS } from '../engine/plans';
import type { Profile, Run } from '../engine/types';
import { App } from './app';
import type { Api } from './ctx';

// Витрина: те же экраны и настоящие результаты движка, но без сервера. Решения живут до перезагрузки страницы.
type Admin = Omit<Views, 'task'> & { tasks: Record<string, Views['task']> };
const data = JSON.parse(document.getElementById('data')!.textContent!) as { runs: Run[]; profile: Profile; admin: Admin };
const find = async (id: string) => { const r = data.runs.find(r => r.id === id); if (!r) throw new Error('The demo has only four sample analyses: a landing page, a quiz, a funnel and an ad'); return structuredClone(r); };
const graded = new Set<string>(), left = () => data.admin.queue.items.filter(i => !graded.has(`${i.run} ${i.key}`));
const stop = () => { throw new Error('This is a demo, nothing changes here. The button works in the real product'); };
const view = async (name: keyof Views, p: Record<string, string> = {}): Promise<unknown> => {
  if (name === 'task') { const list = left(), at = list.findIndex(i => i.run === p.run && i.key === p.key), t = data.admin.tasks[`${p.run} ${p.key}`]; if (at < 0 || !t) throw new Error('Этот совет уже проверен. Откройте следующий из очереди'); const next = list[at + 1] ?? list[0]; return { ...t, left: list.length, next: next && next !== list[at] ? { run: next.run, key: next.key } : null }; }
  if (name === 'queue') return { ...data.admin.queue, items: left(), left: left().length, mine: data.admin.queue.mine + graded.size };
  if (name === 'journal' && p.q) { const q = p.q.toLowerCase(); return data.admin.journal.filter(j => `${j.who} ${j.action} ${j.detail}`.toLowerCase().includes(q)); }
  return structuredClone(data.admin[name as keyof Admin]);
};
const api: Api = {
  showcase: true, runs: async () => structuredClone(data.runs), run: find, profile: async () => data.profile,
  create: async b => ({ id: data.runs.find(r => 'demo' in b && r.kind === b.demo)?.id ?? data.runs[0].id }), createCreative: async () => stop(), retry: async id => ({ id }), remove: async () => {}, saveProfile: async () => {},
  decide: async (id, finding, status) => { const f = data.runs.find(r => r.id === id)?.result?.findings.find(f => f.id === finding); if (f) f.status = status; }, file: (id, n) => `shots/${id}/${n}`,
  billing: async () => ({ on: false, sub: null, prices: { on: false, starter: PLANS.starter.price, pro: PLANS.pro.price, elite: PLANS.elite.price } }), buy: async () => stop(), manage: async () => stop(),
  products: async () => ({ items: [], current: '', plan: null }), addProduct: async () => stop(), pickProduct: async () => stop(), removeProduct: async () => stop(),
  analytics: async () => null, connect: async () => stop(), disconnect: async () => stop(), pages: async () => [],
  feedback: async () => ({ ask: false }), sendFeedback: async () => stop(), skipFeedback: async () => {},
  links: async () => ({ url: 'https://example.com/mcp', hosted: true, items: [] }), unlink: async () => stop(),
  account: async () => ({ email: null, hosted: false }), signOut: async () => {}, removeAccount: async () => {},
  consent: async () => structuredClone(data.admin.consents), saveConsent: async () => stop(),
  admin: { get: view as Api['admin']['get'], post: (async (a: string, b: { run: string; key: string }) => a === 'grade' ? void graded.add(`${b.run} ${b.key}`) : stop()) as Api['admin']['post'] }
};
// Адрес витрины допускает только простые имена после решётки, поэтому /run/quiz превращается в #run-quiz.
const read = () => '/' + location.hash.slice(1).replace('-', '/'), href = (to: string) => '#' + to.slice(1).replace('/', '-');
function Root() {
  const [path, set] = useState(read); useEffect(() => { const f = () => set(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return <App api={api} path={path} go={useCallback((to: string) => { location.hash = href(to); }, [])} href={href} />;
}
createRoot(document.getElementById('root')!).render(<Root />);
