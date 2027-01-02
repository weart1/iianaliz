import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PLANS, usd, type PlanId } from '../engine/plans';
import { SERVICES, depthOf, share, trafficLines } from '../engine/traffic';
import { num, plural } from '../engine/words';
import type { Run, ServiceId } from '../engine/types';
import type { PaidPlan } from '../server/billing';
import { Link, useAct, useApp, useData, when } from './ctx';
import { Icon } from './icons';

/** Выбор продукта в меню. У каждого продукта свой рынок, свои анализы и своя аналитика. */
export function Products() {
  const { api } = useApp(), q = useData(api.products, 'products'), { busy, run } = useAct(), box = useRef<HTMLDetailsElement>(null), d = q.data, cur = d?.items.find(p => p.id === d.current);
  useEffect(() => { const f = (e: Event) => { if (box.current?.open && (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current.contains(e.target as Node))) box.current.open = false; }; addEventListener('pointerdown', f); addEventListener('keydown', f); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', f); }; }, []);
  if (!d || !cur) return null;
  // Страница открывается заново, чтобы на экране не осталось данных прошлого продукта.
  const enter = (fn: () => Promise<unknown>, to = '/') => void run('product', async () => { await fn(); location.assign(to); });
  const add = () => { const name = prompt('What is the product called? If you sell it in several countries, add one product per country.')?.trim(); if (name) enter(() => api.addProduct(name), '/market'); };
  return <details className="prod" ref={box}><summary title={cur.name}><Icon n="store" /><span className="t">{cur.name}</span><Icon n="down" /></summary><div className="prods">
    {d.items.map(p => <button key={p.id} disabled={!!busy} aria-current={p.id === cur.id || undefined} onClick={() => p.id === cur.id ? (box.current!.open = false) : enter(() => api.pickProduct(p.id))}><span>{p.name}<small>{[p.country, p.locked && 'view only'].filter(Boolean).join(', ')}</small></span>{p.id === cur.id && <Icon n="check" />}</button>)}
    <button className="add" disabled={!!busy} onClick={add}><Icon n="plus" />Add a product</button></div></details>;
}
/** Удаление выбранного продукта. Стоит внизу страницы «Рынок и товар». */
export function DropProduct() {
  const { api } = useApp(), d = useData(api.products, 'products').data, { busy, run } = useAct(); if (!d || d.items.length < 2 || d.current === 'main') return null;
  const name = d.items.find(p => p.id === d.current)?.name;
  return <section className="card pad gap"><h2 className="h3">Delete product</h2><p className="muted btn-gap">We delete “{name}”, its analyses and its analytics connection. Pages you have used are not returned.</p><button type="button" className="btn" disabled={!!busy} onClick={() => { if (confirm(`Delete “${name}” with all its analyses?`)) void run('drop', async () => { await api.removeProduct(d.current); location.assign('/'); }); }}><Icon n="trash" />Delete product</button></section>;
}

const ABOUT: Record<PlanId, { who: string; more: string }> = {
  free: { who: 'See it work on your own page', more: 'Full report, nothing blurred out' },
  starter: { who: 'For one project', more: 'Enough for five 4-page funnels' },
  pro: { who: 'For the marketer who answers for the result', more: 'Enough for fifteen 4-page funnels' },
  elite: { who: 'For agencies with many clients', more: 'Front of the queue: runs before other plans' }
};
const EVERY = ['Landing pages, quizzes, funnels and ads', 'Who an ad attracts: age, gender, spending level', 'Ad text: your current one rewritten, and new ideas', 'The ad and its page checked as one path', 'Weak spots marked on your page', 'A preview of the fix, before and after', 'The reason and how sure we are', 'Checks for your country, language and price', 'A brief for a developer or Claude Code', 'Claude connection: run analyses from your chat or editor', 'Phone and desktop', 'PostHog, Google Analytics or Plausible'];
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
export function PlanPage() {
  const { api, say } = useApp(), q = useData(api.products, 'products'), d = q.data, mine = d?.plan, pay = useData(api.billing, 'billing'), b = pay.data, sub = b?.sub, { busy, run } = useAct(), cost = (id: PlanId) => id === 'free' ? 0 : b?.prices[id] ?? PLANS[id].price;
  // Stripe возвращает человека сюда сразу после оплаты. Сверка со Stripe уже прошла, остаётся показать новый тариф.
  const ready = !!b, reload = q.reload; useEffect(() => { if (ready) reload(); }, [ready, reload]);
  useEffect(() => { if (sub && new URLSearchParams(location.search).has('paid')) { say(`${PLANS[sub.plan].name} is active. Thank you!`); history.replaceState(null, '', '/plan'); } }, [sub, say]);
  const leave = (name: string, fn: () => Promise<{ url: string | null }>, done = '') => void run(name, async () => { const { url } = await fn(); if (url) location.assign(url); else { q.reload(); pay.reload(); say(done); } });
  const choose = (id: PaidPlan) => { const p = PLANS[id]; if (sub && !confirm(cost(sub.plan) < cost(id) ? `Switch to ${p.name} for ${usd(cost(id))} a month? You pay the difference for the rest of this billing month today.` : `Switch to ${p.name} for ${usd(cost(id))} a month? It starts today, and the unused part of ${PLANS[sub.plan].name} goes toward your next payments.`)) return; leave(id, () => api.buy(id), `Your plan is now ${p.name}`); };
  return <div className="wrap"><h1 className="page-title">Plan</h1>{q.error && <p className="err">{q.error}</p>}
    {d && !mine && <section className="card pad gap"><p>This account has no limits. Plans apply to customers who signed up on the site.</p></section>}
    {mine && <section className="card pad gap"><h2 className="h3">Current plan: {PLANS[mine.id].name}</h2><p className="usage">Pages used {PLANS[mine.id].once ? 'in total' : 'this month'}: <b>{mine.used} of {PLANS[mine.id].pages}</b></p><div className="meter" aria-hidden="true"><span style={{ width: `${Math.min(100, mine.used / PLANS[mine.id].pages * 100)}%` }} /></div><p className="muted">A landing page, a quiz or an ad counts as one page, an ad together with its page counts as two, and a funnel counts one page per link. Running an analysis again counts too. Failed analyses and samples are free.{!PLANS[mine.id].once && ' Your limit resets on the 1st.'}</p>{sub && <div className="bill"><p className={sub.late ? 'err' : 'muted'}>{sub.late ? 'The last payment did not go through. Update your card to keep the plan.' : sub.until && `${sub.ends ? `${PLANS[sub.plan].name} ends on` : `Next payment: ${usd(cost(sub.plan))} on`} ${day(sub.until)}.`}</p><button className="btn" disabled={!!busy} onClick={() => leave('manage', api.manage)}>{busy === 'manage' ? 'Opening' : 'Manage billing'}</button></div>}</section>}
    <div className="plans">{[PLANS.pro, PLANS.free, PLANS.starter, PLANS.elite].map(p => <section key={p.id} className={`card pad ${p.id}${p.id === mine?.id ? ' mine' : ''}`}><div className="ptop"><h2>{p.name}</h2>{p.id === mine?.id ? <span className="pill blue">your plan</span> : p.id === 'pro' && <span className="pill blue">our best plan</span>}</div><p className="for">{ABOUT[p.id].who}</p><p className="price"><b>{usd(cost(p.id))}</b>{p.price > 0 && ' per month'}</p><p className="per">{p.price ? `$${(cost(p.id) / p.pages).toFixed(2)} per page` : 'No card needed'}</p>
      <ul className="oks">{[<><b>{plural(p.pages, 'page', 'pages')}</b> {p.once ? 'one time' : 'every month'}</>, <><b>{plural(p.products, 'product', 'products')}</b>{p.products > 1 ? ', each with its own market and analytics' : ' with its own market'}</>, <><b>{plural(p.queue, 'analysis', 'analyses')}</b> queued at once, up to {p.day} a day</>, ABOUT[p.id].more].map((x, i) => <li key={i}><Icon n="check" /><span>{x}</span></li>)}</ul>{mine && b?.on && p.id !== 'free' && p.id !== (sub ? sub.plan : mine.id) && <button className="btn buy" disabled={!!busy} onClick={() => choose(p.id as PaidPlan)}>{busy === p.id ? 'One moment' : sub ? `Switch to ${p.name}` : `Get ${p.name}`}</button>}</section>)}</div>
    <section className="card pad all"><h2 className="h3">Included in every plan, even Free</h2><ul className="oks">{EVERY.map(x => <li key={x}><Icon n="check" /><span>{x}</span></li>)}</ul></section>
    {mine && b?.on && <p className="muted foot-note">You pay monthly by card through Stripe and can cancel any time in “Manage billing”. The plan then works until the end of the paid month.</p>}
    {mine && b && !b.on && <p className="muted foot-note">Paid plans open soon, so you can’t change your plan yourself yet.</p>}</div>;
}

type Field = [string, string, string]; // имя, подпись, пример
const SETUP: Record<ServiceId, { fields: Field[]; secret: Field; steps: string[] }> = {
  posthog: { fields: [['project', 'Project ID', '12345']], secret: ['secret', 'Personal API key', 'phx_…'], steps: ['In PostHog, open your account settings, go to Personal API keys and create a key.', 'Give the key one permission: Query, Read. Nothing else is needed.', 'The project ID is in the page address after /project/.'] },
  ga4: { fields: [['property', 'Property ID', '123456789']], secret: ['secret', 'Service account key, the full text of the JSON file', '{ "type": "service_account", … }'], steps: ['In Google Cloud, enable the Google Analytics Data API, create a service account and download its key as JSON.', 'In Google Analytics, open Admin, Property access management and add that account’s email with the Viewer role.', 'The property ID is in Property details in the same place. It is a number, not a G-XXXX code.'] },
  plausible: { fields: [['site', 'Site in Plausible', 'example.com']], secret: ['secret', 'Stats API key', 'key'], steps: ['In Plausible, open your account settings, go to API Keys and create a Stats API key.', 'Enter the site exactly as it is written in Plausible.'] }
};
export function Analytics() {
  const { api, go } = useApp(), q = useData(async () => ({ now: await api.analytics() }), 'analytics'), { busy, run } = useAct(), [s, setS] = useState<ServiceId>('posthog'), [f, setF] = useState<Record<string, string>>({ region: 'us' }), now = q.data?.now;
  const pages = useData(async () => now ? api.pages() : [], `pages-${now?.service}-${now?.at}`), set = SETUP[s];
  const save = (e: FormEvent) => { e.preventDefault(); void run('save', async () => { const names = [...set.fields.map(x => x[0]), ...(s === 'posthog' ? ['region'] : [])]; const c = await api.connect(s, Object.fromEntries(names.map(n => [n, f[n] ?? ''])), f.secret ?? ''); setF({ region: 'us' }); q.set(() => ({ now: c })); }, `${SERVICES[s]} connected`); };
  return <div className="wrap narrow"><h1 className="page-title">Analytics</h1>{q.error && <p className="err">{q.error}</p>}
    {q.data && !now && <><p className="muted lead-text">Connect the service that counts your visitors. We take the funnel numbers from it and show which devices people use and how far they scroll.</p>
      <form className="card pad form" onSubmit={save}><div className="seg" role="group" aria-label="Service">{(Object.keys(SERVICES) as ServiceId[]).map(k => <button key={k} type="button" aria-pressed={s === k} onClick={() => { setS(k); setF({ region: 'us' }); }}>{SERVICES[k]}</button>)}</div>
        <ol className="how">{set.steps.map(t => <li key={t}>{t}</li>)}</ol>
        {s === 'posthog' && <div className="seg small" role="group" aria-label="Where your PostHog is">{[['us', 'us.posthog.com'], ['eu', 'eu.posthog.com']].map(([k, t]) => <button key={k} type="button" aria-pressed={f.region === k} onClick={() => setF({ ...f, region: k })}>{t}</button>)}</div>}
        <div className="fields">{set.fields.map(([k, l, ph]) => <label key={k} className="w">{l}<input required value={f[k] ?? ''} placeholder={ph} autoComplete="off" onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}
          <label className="w">{set.secret[1]}{s === 'ga4' ? <textarea className="area" required rows={5} spellCheck={false} value={f.secret ?? ''} placeholder={set.secret[2]} onChange={e => setF({ ...f, secret: e.target.value })} /> : <input required type="password" autoComplete="off" value={f.secret ?? ''} placeholder={set.secret[2]} onChange={e => setF({ ...f, secret: e.target.value })} />}<small>We store the key encrypted and never show it again. We read only totals per page, no data about individual people.</small></label></div>
        <button className="btn primary gap-top" disabled={!!busy}>{busy ? 'Checking' : 'Connect'}</button></form></>}
    {now && <><section className="card pad gap"><div className="ph"><div><h2 className="h3">{SERVICES[now.service]}</h2><p className="muted">{[now.settings.project && `project ${now.settings.project}`, now.settings.property && `property ${now.settings.property}`, now.settings.site, now.settings.email].filter(Boolean).join(', ')}</p></div><button className="btn" disabled={!!busy} onClick={() => { if (confirm(`Disconnect ${SERVICES[now.service]}? Past analyses stay.`)) void run('off', async () => { await api.disconnect(); q.set(() => ({ now: null })); }, 'Disconnected'); }}>Disconnect</button></div>
      {now.error ? <p className="err">{now.error}</p> : <p className="ok-line"><Icon n="check" />Working. Last checked {when(now.at)}</p>}<p className="muted gap-top">The connection belongs to the selected product. New analyses use numbers for the last 30 days.</p></section>
      <h2 className="h3 eh">Most visited pages</h2>{pages.error ? <p className="err">{pages.error}</p> : !pages.data ? <p className="muted load">Loading</p> : !pages.data.length ? <p className="card pad muted">No visits in the last 30 days. Check that you chose the right project.</p> : <div className="card tw"><table><thead><tr><th>Page</th><th className="r">Visitors</th><th className="r">On a phone</th><th><span className="sr">Actions</span></th></tr></thead><tbody>{pages.data.map(p => { const ph = share(p, 'phone'); return <tr key={p.site + p.page}><td className="addr">{p.site}{p.page}</td><td className="r">{num(p.visitors)}</td><td className="r">{ph === null ? '' : `${num(ph * 100)}%`}</td><td className="r"><button className="btn" onClick={() => go(`/new/landing?url=${encodeURIComponent(`https://${p.site}${p.page}`)}`)}>Analyze</button></td></tr>; })}</tbody></table></div>}</>}
  </div>;
}

/** Цифры из аналитики внутри отчёта. */
export function TrafficCard({ run }: { run: Run }) {
  const r = run.result!, t = r.traffic, pages = r.screens.filter(s => s.side !== 'ad'); if (!t) return null;
  const rows = t.pages.map((p, i) => ({ p, s: pages[i] })).filter(x => x.s?.url);
  return <section className="card pad traffic"><h2>What {SERVICES[t.service]} shows</h2><p className="muted">Visitors in the 30 days before the analysis.{run.kind === 'funnel' && ' For each page we count everyone who opened it, even if they did not come from the previous step.'}</p>
    {rows.map(({ p, s }, i) => { const ph = p && share(p, 'phone'), d = depthOf(p), page = pages[i], below = p && d !== null && run.kind !== 'quiz' && pages.length === t.pages.length ? r.findings.filter(f => f.screen === page.n && f.box.y > d * page.h).length : 0; return <div key={i} className="tr">{rows.length > 1 && <h3>{s.title}</h3>}{!p ? <p className="muted">We found no visits to this page. Check that it is in the same project.</p> : <><dl><div><dt>Visitors</dt><dd>{num(p.visitors)}</dd></div>{ph !== null && <div><dt>On a phone</dt><dd>{num(ph * 100)}%</dd></div>}{d !== null && <div><dt>Scroll to</dt><dd>{num(d * 100)}%</dd></div>}{p.seconds !== null && p.visitors >= 30 && <div><dt>Time on page</dt><dd>{num(Math.round(p.seconds))} s</dd></div>}</dl>{trafficLines(p, run.device, below).map(x => <p key={x} className="tl"><Icon n="bulb" />{x}</p>)}</>}</div>; })}</section>;
}
