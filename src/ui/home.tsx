import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Device, Kind, PageKind, Run, StepInput } from '../engine/types';
import { SERVICES } from '../engine/traffic';
import { KIND, Link, adviceWord, useApp, useData, when } from './ctx';
import { NewCreative } from './creative';
import { Icon } from './icons';
import { Flag } from './picker';
import { placeOf } from './places';
import { Voice } from './voice';

const ABOUT: Record<PageKind, [string, string]> = {
  landing: ['Explain the page', 'Where people come from, what they should do and what happens next. For example: ads lead here, people leave a request, a manager calls and sells the course.'],
  quiz: ['Explain the quiz', 'Who takes it, why you ask these questions and what people get at the end. For example: we match skincare, and a manager builds a set from the answers.'],
  funnel: ['Explain the funnel', 'Where people come from, what each step is for, where you make money and what is done on purpose. For example: the first step sells a trial set almost at cost, and we earn on the subscription.']
};
const blank = (title = ''): StepInput => ({ title, url: '', visits: null });
const START: Record<PageKind, () => StepInput[]> = { landing: () => [blank()], quiz: () => [blank()], funnel: () => [blank('Landing page'), blank('Product'), blank('Checkout'), blank('Order')] };
const HINT: Record<PageKind, string> = {
  landing: 'We capture the whole page, find the weak spots and show how to fix them.',
  quiz: 'We go through the questions like a regular visitor. We never fill in contacts or submit forms.',
  funnel: 'Add the pages in order and how many people reach each one. We find where you lose the most.'
};

export function NewRun({ kind: first = 'landing' }: { kind?: Kind }) {
  const [kind, setKind] = useState<Kind>(first);
  const head = <div className="seg" role="group" aria-label="What to analyze">{(Object.keys(KIND) as Kind[]).map(k => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND[k]}</button>)}</div>;
  return kind === 'creative' || kind === 'path' ? <NewCreative head={head} path={kind === 'path'} /> : <NewPage kind={kind} head={head} />;
}

function NewPage({ kind, head }: { kind: PageKind; head: ReactNode }) {
  const { api, go, say } = useApp(), [device, setDevice] = useState<Device>('phone'), [steps, setSteps] = useState(START[kind]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [about, setAbout] = useState('');
  const profile = useData(api.profile, 'profile').data, place = placeOf(profile?.country ?? '');
  const source = useData(async () => ({ now: await api.analytics() }), 'analytics').data?.now, own = steps.some(s => s.visits !== null), ph = source && !own ? 'automatic' : 'number';
  // Ссылка из списка страниц аналитики.
  useEffect(() => { const u = new URLSearchParams(location.search).get('url'); if (u) setSteps(s => s.map((x, i) => i ? x : { ...x, url: u })); }, []);
  // Ссылка остаётся при переходе между лендингом, квизом и воронкой.
  const was = useRef(kind); useEffect(() => { if (was.current === kind) return; was.current = kind; setError(''); setSteps(s => { const n = START[kind](); n[0].url = s[0].url; return n; }); }, [kind]);
  const edit = (i: number, p: Partial<StepInput>) => setSteps(s => s.map((x, j) => j === i ? { ...x, ...p } : x));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (api.showcase) return say('The demo shows ready-made samples. Sign up to analyze your own pages');
    if (!steps.some(s => s.url.trim())) return setError('Paste a link to your page');
    setBusy(true); setError('');
    try { const { id } = await api.create({ kind, device, title: '', about, steps: kind === 'funnel' ? steps.filter(s => s.url.trim() || s.visits !== null) : steps }); go(`/run/${id}`); }
    catch (x) { setError(x instanceof Error ? x.message : 'Could not start the analysis'); setBusy(false); }
  };
  return <form className="card new" onSubmit={submit}>
    {head}
    <p className="muted hint">{HINT[kind]}</p>
    {kind !== 'funnel'
      ? <input className="url" inputMode="url" autoComplete="url" aria-label="Page link" placeholder="Paste a link to your page" value={steps[0].url} onChange={e => edit(0, { url: e.target.value })} />
      : <div className="steps"><div className="sh" aria-hidden="true"><span /><span>Step</span><span>Link</span><span>Visitors a month</span><span /></div>
        {steps.map((s, i) => <div key={i} className="st"><b>{i + 1}</b>
          <input aria-label={`Step ${i + 1} name`} value={s.title} maxLength={80} onChange={e => edit(i, { title: e.target.value })} />
          <input aria-label={`Step ${i + 1} link`} inputMode="url" placeholder={i === steps.length - 1 ? 'optional' : 'https://'} value={s.url} onChange={e => edit(i, { url: e.target.value })} />
          <input aria-label={`Step ${i + 1} visitors`} inputMode="numeric" placeholder={ph} value={s.visits ?? ''} onChange={e => { const d = e.target.value.replace(/\D/g, '').slice(0, 9); edit(i, { visits: d ? +d : null }); }} />
          <button type="button" className="btn icon" aria-label={`Remove step ${i + 1}`} disabled={steps.length < 3} onClick={() => setSteps(x => x.filter((_, j) => j !== i))}><Icon n="x" /></button></div>)}
        {steps.length < 8 && <button type="button" className="btn white" onClick={() => setSteps(s => [...s, blank(`Step ${s.length + 1}`)])}><Icon n="plus" />Add a step</button>}</div>}
    {kind === 'funnel' && <p className="muted hint src-line">{source ? own ? 'You entered your own numbers, so we don’t use analytics to calculate losses.' : `Leave the numbers empty and we take visitors for the last 30 days from ${SERVICES[source.service]}. A step without a link will have no number.` : <>You don’t have to type the numbers: <Link to="/analytics" className="text">connect your analytics</Link>.</>}</p>}
    <Voice label={ABOUT[kind][0]} hint={ABOUT[kind][1]} value={about} onChange={setAbout} />
    {error && <p className="err" role="alert">{error}</p>}
    <div className="row">
      <div className="seg small" role="group" aria-label="Device"><button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')}><Icon n="phone" />Phone</button><button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}><Icon n="screen" />Desktop</button></div>
      <Link to="/market" className="mk">{place && profile?.product ? <Flag of={place} /> : <Icon n="globe" />}{profile?.product ? [profile.country, profile.product].filter(Boolean).join(', ') : 'Set your market and product'}</Link>
      <button className="btn primary" disabled={busy}>{busy ? 'Starting' : 'Analyze'}<Icon n="arrow" /></button>
    </div>
  </form>;
}

const EX: [Kind, string, string][] = [['landing', 'Landing page analysis', 'A vague headline, a hidden button, a long form.'], ['quiz', 'Quiz analysis', 'Extra questions and contacts before the result.'], ['funnel', 'Funnel analysis', 'Where people leave and how many orders you could win back.'], ['creative', 'Ad analysis', 'Who the ad attracts, how strong it is and what to change.'], ['path', 'Ad and page together', 'Does the page keep the promise of the ad, and for the same people?']];

export function Home() {
  const { api, go, say } = useApp(), runs = useData(api.runs, 'runs', r => r.some(x => x.state === 'queued' || x.state === 'running') ? 2000 : false), [busy, setBusy] = useState<Kind | null>(null);
  const demoOf = (k: Kind) => runs.data?.find(r => r.demo && r.kind === k && r.state !== 'failed');
  const open = async (k: Kind) => { const d = demoOf(k); if (d) return go(`/run/${d.id}`); setBusy(k); try { go(`/run/${(await api.create({ demo: k })).id}`); } catch (e) { say(e instanceof Error ? e.message : 'Could not open the sample'); setBusy(null); } };
  const own = runs.data?.filter(r => !r.demo).slice(0, 5) ?? [];
  return <div className="wrap home"><h1 className="hello">What shall we analyze?</h1><NewRun />
    <h2 className="h3 eh">See it on ready-made samples</h2>
    <div className="cards3">{EX.map(([k, t, d]) => <button key={k} className="card" onClick={() => void open(k)} disabled={busy !== null}><Pic kind={k} /><span className="h3">{t}</span><span className="d">{busy === k ? 'Opening the sample' : d}</span></button>)}</div>
    {own.length > 0 && <><h2 className="h3 eh">Recent analyses</h2><div className="card"><RunTable runs={own} /></div></>}
  </div>;
}

export function RunTable({ runs }: { runs: Run[] }) {
  return <div className="tw"><table><thead><tr><th>Analysis</th><th>Type</th><th>Status</th><th>When</th></tr></thead><tbody>{runs.map(r => <tr key={r.id}>
    <td><Link to={`/run/${r.id}`} className="open">{r.title}</Link></td><td>{KIND[r.kind]}</td><td><State run={r} /></td><td className="muted">{when(r.createdAt)}</td></tr>)}</tbody></table></div>;
}
export function State({ run: r }: { run: Run }) {
  if (r.state === 'failed') return <span className="pill bad">Failed</span>;
  if (r.state !== 'done') return <span className="pill blue">{r.stage || 'Analyzing'}</span>;
  const left = r.result!.findings.filter(f => f.status === 'new').length; return <span className="pill">{left ? adviceWord(left) : 'All reviewed'}</span>;
}

/** Маленькие схемы для карточек примеров: что было и что стало. */
function Pic({ kind }: { kind: Kind }) {
  const red = '#e5484d', blue = '#29a5db', ink = '#101010', soft = '#d6d6d6';
  return <span className="pic"><svg viewBox="0 0 324 158" aria-hidden="true">
    {kind === 'landing' && [0, 1].map(i => <g key={i} transform={`translate(${i ? 178 : 44} 24)`}><rect width="104" height="150" rx="12" fill="#fff" stroke="#dcdcdc" /><rect x="14" y="18" width={i ? 74 : 60} height="9" rx="4.5" fill={ink} /><rect x="14" y="34" width="50" height="6" rx="3" fill={soft} />{i ? <rect x="14" y="52" width="58" height="19" rx="9.5" fill={blue} /> : <rect x="12" y="52" width="80" height="34" rx="7" fill="none" stroke={red} strokeWidth="2" strokeDasharray="5 4" />}<rect x="14" y="98" width="76" height="40" rx="8" fill="#efefef" /></g>)}
    {kind === 'landing' && <path d="M156 80h14m-5-5 5 5-5 5" stroke={ink} strokeWidth="2.200" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
    {kind === 'quiz' && [0, 1, 2].map(i => <g key={i} transform={`translate(${36 + i * 88} 26)`} opacity={i === 1 ? .55 : 1}><rect width="76" height="112" rx="12" fill="#fff" stroke={i === 1 ? red : '#dcdcdc'} strokeWidth={i === 1 ? 2 : 1} /><rect x="12" y="16" width="46" height="8" rx="4" fill={ink} />{[0, 1, 2].map(j => <rect key={j} x="12" y={36 + j * 22} width="52" height="15" rx="7.5" fill={i === 2 && !j ? blue : '#efefef'} />)}{i === 1 && <path d="M10 100 66 12" stroke={red} strokeWidth="2.400" />}</g>)}
    {kind === 'creative' && <><rect x="44" y="22" width="106" height="132" rx="12" fill="#fff" stroke="#dcdcdc" /><rect x="58" y="38" width="66" height="9" rx="4.5" fill={ink} /><rect x="56" y="60" width="82" height="58" rx="8" fill="none" stroke={red} strokeWidth="2" strokeDasharray="5 4" /><circle cx="97" cy="83" r="11" fill={soft} /><path d="M76 112a21 17 0 0 1 42 0" fill={soft} /><rect x="58" y="130" width="48" height="10" rx="5" fill={soft} />{[22, 48, 76, 52, 28, 12].map((h, i) => <rect key={i} x={176 + i * 19} y={132 - h} width="14" height={h} rx="4" fill={blue} opacity={i === 2 ? 1 : .42} />)}<rect x="176" y="138" width="109" height="2" fill={soft} /></>}
    {kind === 'path' && <><rect x="36" y="28" width="92" height="118" rx="12" fill="#fff" stroke="#dcdcdc" /><rect x="50" y="44" width="60" height="9" rx="4.5" fill={ink} /><rect x="50" y="64" width="64" height="42" rx="8" fill="#efefef" /><rect x="50" y="118" width="40" height="13" rx="6.5" fill={blue} /><rect x="196" y="16" width="92" height="158" rx="12" fill="#fff" stroke="#dcdcdc" /><rect x="210" y="34" width="60" height="9" rx="4.5" fill={ink} /><rect x="210" y="52" width="46" height="6" rx="3" fill={soft} /><rect x="210" y="68" width="50" height="15" rx="7.5" fill={blue} /><rect x="210" y="98" width="64" height="44" rx="8" fill="#efefef" /><path d="M136 48h52" stroke={blue} strokeWidth="2.400" strokeLinecap="round" /><path d="M136 86h52" stroke={red} strokeWidth="2.400" strokeDasharray="5 5" strokeLinecap="round" /><path d="M136 124h52" stroke={blue} strokeWidth="2.400" strokeLinecap="round" /></>}
    {kind === 'funnel' && [236, 150, 58, 26].map((w, i) => <g key={i} transform={`translate(44 ${24 + i * 30})`}><rect width="236" height="20" rx="4" fill="#ececec" /><rect width={w} height="20" rx="4" fill={i === 2 ? red : blue} /></g>)}
  </svg></span>;
}
