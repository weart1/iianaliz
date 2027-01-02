'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Kind } from '../engine/types';
import { Provider, Link, useApp, type Api } from './ctx';
import { Analytics, PlanPage, Products } from './cabinet';
import { ClaudePage } from './claude';
import { Icon } from './icons';
import { Home, NewRun } from './home';
import { Report } from './report';
import { Briefs, BriefPage, Ideas, Market, Privacy, Runs } from './pages';
import { Admin, ADMIN_NAV, type Nav } from './admin';
import { ROLES, can, type Views } from '../admin/shared';

const NAV: Nav[] = [
  ['/', 'Home', 'home'],
  ['/runs', 'Analyses', 'inbox', [['/runs/landing', 'Landing pages'], ['/runs/quiz', 'Quizzes'], ['/runs/funnel', 'Funnels'], ['/runs/creative', 'Ad creatives'], ['/runs/path', 'Ads with pages']]],
  ['/ideas', 'Suggestions', 'bulb'], ['/briefs', 'Briefs', 'file'], ['/market', 'Market & product', 'globe'], ['/analytics', 'Analytics', 'gauge'], ['/claude', 'Claude', 'spark'], ['/plan', 'Plan', 'coins'], ['/privacy', 'Data & privacy', 'shield']
];
const Mark = () => <svg className="mark" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="#29a5db" /><path d="M8 19v-5M14 19V9M20 19v-7" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" /></svg>;

function Side({ fold, close, who }: { fold: () => void; close: () => void; who: Who | null }) {
  const { path, api, seat, say } = useApp(), admin = path === '/admin' || path.startsWith('/admin/'), me = seat.me?.me, on = (p: string) => path === p ? { 'aria-current': 'page' as const } : {};
  const open = (to: string) => to === '/runs' ? /^\/(runs?|new)(\/|$)/.test(path) : /^\/admin\/(training|examples|versions?)/.test(path), ready = admin && me && !me.need;
  const nav = admin ? ready ? ADMIN_NAV.filter(n => !n[4] || can(me.role, n[4])) : [] : NAV;
  return <aside className="side" aria-label="Menu">
    <div className="brand"><Link to={admin ? '/admin' : '/'} aria-label="Home"><Mark /></Link><button onClick={fold} aria-label="Collapse or expand the menu"><Icon n="panel" /></button></div>
    {!admin && <Products />}
    {admin ? <p className="zone"><Icon n="lock" /><span className="t">Админка</span></p> : <Link to="/new" className="search" onClick={close}><Icon n="plus" /><span className="t">New analysis</span></Link>}
    <nav className="nav" aria-label="Sections">{nav.map(([to, t, ic, sub]) => <div key={to}>
      <Link to={to} onClick={close} title={t} {...on(to)}><Icon n={ic} /><span className="t">{t}</span></Link>
      {sub && open(to) && sub.map(([s, l]) => <Link key={s} to={s} className="sub" onClick={close} {...on(s)}><span className="t">{l}</span></Link>)}
    </div>)}</nav>
    <div className="foot">
      {admin && me && <Link to="/admin/account" className="foot-link" onClick={close} title="Мой вход" {...on('/admin/account')}><Icon n="user" /><span className="t">{me.name}, {ROLES[me.role][0].toLowerCase()}</span></Link>}
      {!admin && who?.email && <button className="foot-link" title="Log out" onClick={() => void api.signOut().then(() => location.assign('/'), e => say(e instanceof Error ? e.message : 'Could not log out'))}><Icon n="user" /><span className="t">Log out</span></button>}
      {(admin || !who?.email) && <Link to={admin ? '/' : '/admin'} className="foot-link" onClick={close} title={admin ? 'В кабинет' : 'Admin'}><Icon n={admin ? 'store' : 'settings'} /><span className="t">{admin ? 'В кабинет' : 'Admin'}</span></Link>}
      <p className="where t">{api.showcase ? 'Demo, made-up data' : who?.email ?? (who?.hosted ? 'Owner account' : 'Running on your computer')}</p></div>
  </aside>;
}

function Route() {
  const { path } = useApp(), [a = '', b = ''] = path.split('/').filter(Boolean);
  if (!a) return <Home />;
  if (a === 'new') return <div className="wrap narrow"><h1 className="page-title">New analysis</h1><NewRun key={b} kind={(['landing', 'quiz', 'funnel', 'creative', 'path'].includes(b) ? b : 'landing') as Kind} /></div>;
  if (a === 'runs') return <Runs kind={b as Kind | ''} />;
  if (a === 'run' && b) return <Report key={b} id={b} />;
  if (a === 'ideas') return <Ideas />;
  if (a === 'briefs') return <Briefs />;
  if (a === 'brief' && b) return <BriefPage key={b} id={b} />;
  if (a === 'market') return <Market />;
  if (a === 'analytics') return <Analytics />;
  if (a === 'claude') return <ClaudePage />;
  if (a === 'plan') return <PlanPage />;
  if (a === 'privacy') return <Privacy />;
  if (a === 'admin') return <div lang="ru"><Admin page={b} /></div>;
  return <div className="wrap"><h1 className="page-title">This page does not exist</h1><Link to="/" className="btn">Home</Link></div>;
}

type Who = Awaited<ReturnType<Api['account']>>;
export function App({ api, path, go, href }: { api: Api; path: string; go: (to: string) => void; href: (to: string) => string }) {
  const [rail, setRail] = useState(false), [menu, setMenu] = useState(false), [toast, setToast] = useState(''), view = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((t: string) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 3600); }, []);
  useEffect(() => { view.current?.scrollTo(0, 0); view.current?.focus({ preventScroll: true }); }, [path]);
  // Кто вошёл в админку. Узнаём один раз и снова, когда сеанс закончился.
  const [me, setMe] = useState<Views['me'] | null>(null), [lost, setLost] = useState(''), admin = path === '/admin' || path.startsWith('/admin/');
  const reload = useCallback(async () => { try { setMe(await api.admin.get('me')); setLost(''); } catch (e) { setLost(e instanceof Error ? e.message : 'Сервер не отвечает'); } }, [api]);
  useEffect(() => { if (admin && !me) void reload(); }, [admin, me, reload]);
  useEffect(() => { const f = () => void reload(); addEventListener('admin-out', f); return () => removeEventListener('admin-out', f); }, [reload]);
  const [who, setWho] = useState<Who | null>(null); useEffect(() => { if (!admin && !who) api.account().then(setWho, () => {}); }, [api, admin, who]);
  const ctx = useMemo(() => ({ api, path, go, href, say, seat: { me, error: lost, reload } }), [api, path, go, href, say, me, lost, reload]);
  return <Provider value={ctx}>
    <div className={`app${rail ? ' rail' : ''}${menu ? ' menu-open' : ''}`} onKeyDown={e => { if (e.key === 'Escape') setMenu(false); }}>
      <div className="mobile"><button onClick={() => setMenu(true)} aria-label="Open the menu" aria-expanded={menu}><Icon n="menu" /></button><span>Upvertly</span></div>
      {menu && <button className="veil" aria-label="Close the menu" onClick={() => setMenu(false)} />}
      <Side fold={() => menu ? setMenu(false) : setRail(r => !r)} close={() => setMenu(false)} who={who} />
      <main className="main"><div className="scroll" ref={view} tabIndex={-1} id="view">{api.showcase && admin && <p className="demo-strip">Учебный пример: сайты, люди и оценки выдуманы</p>}<Route /></div></main>
    </div>
    <div role="status" aria-live="polite">{toast && <div className="toast">{toast}</div>}</div>
  </Provider>;
}
