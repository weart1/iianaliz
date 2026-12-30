import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Profile, Run } from '../engine/types';
import { App } from './app';
import type { Api } from './ctx';

// Витрина: те же экраны и настоящие результаты движка, но без сервера. Решения живут до перезагрузки страницы.
const data = JSON.parse(document.getElementById('data')!.textContent!) as { runs: Run[]; profile: Profile };
const find = async (id: string) => { const r = data.runs.find(r => r.id === id); if (!r) throw new Error('Такого примера нет'); return structuredClone(r); };
const api: Api = {
  showcase: true, runs: async () => structuredClone(data.runs), run: find, profile: async () => data.profile,
  create: async b => ({ id: data.runs.find(r => 'demo' in b && r.kind === b.demo)?.id ?? data.runs[0].id }), retry: async () => {}, remove: async () => {}, saveProfile: async () => {},
  decide: async (id, finding, status) => { const f = data.runs.find(r => r.id === id)?.result?.findings.find(f => f.id === finding); if (f) f.status = status; }, file: (id, n) => `shots/${id}/${n}`
};
// Адрес витрины допускает только простые имена после решётки, поэтому /run/quiz превращается в #run-quiz.
const read = () => '/' + location.hash.slice(1).replace('-', '/'), href = (to: string) => '#' + to.slice(1).replace('/', '-');
function Root() {
  const [path, set] = useState(read); useEffect(() => { const f = () => set(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return <App api={api} path={path} go={useCallback((to: string) => { location.hash = href(to); }, [])} href={href} />;
}
createRoot(document.getElementById('root')!).render(<Root />);
