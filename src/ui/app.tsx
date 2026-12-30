'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Kind } from '../engine/types';
import { Provider, Link, useApp, type Api } from './ctx';
import { Icon, type IconName } from './icons';
import { Home, NewRun } from './home';
import { Report } from './report';
import { Briefs, BriefPage, Ideas, Market, Runs } from './pages';

const NAV: [string, string, IconName, [string, string][]?][] = [
  ['/', 'Главная', 'home'],
  ['/runs', 'Анализы', 'inbox', [['/runs/landing', 'Лендинги'], ['/runs/quiz', 'Квизы'], ['/runs/funnel', 'Воронки']]],
  ['/ideas', 'Рекомендации', 'bulb'], ['/briefs', 'Задания', 'file'], ['/market', 'Рынок и товар', 'globe']
];
const Mark = () => <svg className="mark" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="#29a5db" /><path d="M8 19v-5M14 19V9M20 19v-7" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" /></svg>;

function Side({ fold, close }: { fold: () => void; close: () => void }) {
  const { path, api } = useApp(), on = (p: string) => path === p ? { 'aria-current': 'page' as const } : {};
  const open = path.startsWith('/runs') || path.startsWith('/run/') || path.startsWith('/new');
  return <aside className="side" aria-label="Меню">
    <div className="brand"><Link to="/" aria-label="На главную"><Mark /></Link><button onClick={fold} aria-label="Свернуть или развернуть меню"><Icon n="panel" /></button></div>
    <Link to="/new" className="search" onClick={close}><Icon n="plus" /><span className="t">Новый анализ</span></Link>
    <nav className="nav" aria-label="Разделы">{NAV.map(([to, t, ic, sub]) => <div key={to}>
      <Link to={to} onClick={close} title={t} {...on(to)}><Icon n={ic} /><span className="t">{t}</span></Link>
      {sub && open && sub.map(([s, l]) => <Link key={s} to={s} className="sub" onClick={close} {...on(s)}><span className="t">{l}</span></Link>)}
    </div>)}</nav>
    <div className="foot"><p className="where t">{api.showcase ? 'Витрина с учебными примерами' : 'Работает на вашем компьютере'}</p></div>
  </aside>;
}

function Route() {
  const { path } = useApp(), [a = '', b = ''] = path.split('/').filter(Boolean);
  if (!a) return <Home />;
  if (a === 'new') return <div className="wrap narrow"><h1 className="page-title">Новый анализ</h1><NewRun key={b} kind={(['landing', 'quiz', 'funnel'].includes(b) ? b : 'landing') as Kind} /></div>;
  if (a === 'runs') return <Runs kind={b as Kind | ''} />;
  if (a === 'run' && b) return <Report key={b} id={b} />;
  if (a === 'ideas') return <Ideas />;
  if (a === 'briefs') return <Briefs />;
  if (a === 'brief' && b) return <BriefPage key={b} id={b} />;
  if (a === 'market') return <Market />;
  return <div className="wrap"><h1 className="page-title">Такой страницы нет</h1><Link to="/" className="btn">На главную</Link></div>;
}

export function App({ api, path, go, href }: { api: Api; path: string; go: (to: string) => void; href: (to: string) => string }) {
  const [rail, setRail] = useState(false), [menu, setMenu] = useState(false), [toast, setToast] = useState(''), view = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((t: string) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 3600); }, []);
  useEffect(() => { view.current?.scrollTo(0, 0); view.current?.focus({ preventScroll: true }); }, [path]);
  const ctx = useMemo(() => ({ api, path, go, href, say }), [api, path, go, href, say]);
  return <Provider value={ctx}>
    <div className={`app${rail ? ' rail' : ''}${menu ? ' menu-open' : ''}`} onKeyDown={e => { if (e.key === 'Escape') setMenu(false); }}>
      <div className="mobile"><button onClick={() => setMenu(true)} aria-label="Открыть меню" aria-expanded={menu}><Icon n="menu" /></button><span>Анализ страниц</span></div>
      {menu && <button className="veil" aria-label="Закрыть меню" onClick={() => setMenu(false)} />}
      <Side fold={() => menu ? setMenu(false) : setRail(r => !r)} close={() => setMenu(false)} />
      <main className="main"><div className="scroll" ref={view} tabIndex={-1} id="view"><Route /></div></main>
    </div>
    <div role="status" aria-live="polite">{toast && <div className="toast">{toast}</div>}</div>
  </Provider>;
}
