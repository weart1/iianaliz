import { useEffect, useMemo, useRef, useState } from 'react';
import type { Finding, Run, Screen, Shot, Status } from '../engine/types';
import { FEW, drops, gain, worstStep } from '../engine/funnel';
import { SPOTS } from '../engine/spots';
import { cash, num, plural } from '../engine/words';
import { CERT, KIND, LEVEL, Link, adviceWord, useApp, useData, when } from './ctx';
import { TrafficCard } from './cabinet';
import { CreativeBody } from './creative';
import { PathBody } from './path';
import { Icon } from './icons';

type Decide = (f: Finding, s: Status, reason?: string) => void;
const REASONS = ['The analysis is wrong', 'Not our style', 'Already fixed'];

export function Report({ id }: { id: string }) {
  const { api, go, say } = useApp(), q = useData(() => api.run(id), `run-${id}`, r => r.state === 'queued' || r.state === 'running' ? 900 : false), run = q.data;
  const ready = run?.state === 'done'; useEffect(() => { if (ready) dispatchEvent(new Event('run-done')); }, [ready]);
  if (q.error && !run) return <div className="wrap"><h1 className="page-title">The analysis did not open</h1><p className="muted gap">{q.error}</p><Link to="/runs" className="btn">All analyses</Link></div>;
  if (!run) return <div className="wrap"><p className="muted load">Loading</p></div>;
  const act = async (fn: () => Promise<unknown>, after: () => void) => { try { await fn(); after(); } catch (e) { say(e instanceof Error ? e.message : 'Something went wrong'); } };
  const decide: Decide = (f, status, reason) => {
    const was = f.status, put = (s: Status) => q.set(r => ({ ...r, result: r.result && { ...r.result, findings: r.result.findings.map(x => x.id === f.id ? { ...x, status: s } : x) } }));
    put(status); void api.decide(id, f.id, status, reason ?? null).catch(e => { put(was); say(e instanceof Error ? e.message : 'Your choice was not saved'); });
  };
  const taken = run.result?.findings.filter(f => f.status === 'accepted' || f.status === 'done').length ?? 0;
  return <div className="wrap rep">
    <header className="rh"><div><Link to={`/runs/${run.kind}`} className="back"><Icon n="left" />Analyses</Link><h1>{run.title}</h1>
      <p className="meta"><span className="pill">{KIND[run.kind]}</span>{run.result?.creative && <span className="pill">{SPOTS[run.result.creative.input.spot].name}</span>}{run.kind !== 'creative' && <span className="pill">{run.device === 'phone' ? 'Phone' : 'Desktop'}</span>}{run.demo && <span className="pill blue">Sample, made-up data</span>}<span className="muted">{when(run.createdAt)}</span></p></div>
      <div className="acts">{!api.showcase && (run.state === 'done' || run.state === 'failed') && <><button className="btn" onClick={() => void act(async () => { const r = await api.retry(id); if (r.id !== id) go(`/run/${r.id}`); }, q.reload)}><Icon n="history" />Run again</button><button className="btn icon" aria-label="Delete the analysis" onClick={() => { if (confirm('Delete this analysis and its screenshots?')) void act(() => api.remove(id), () => go('/runs')); }}><Icon n="trash" /></button></>}
        {run.state === 'done' && (taken ? <Link to={`/brief/${id}`} className="btn primary"><Icon n="file" />Brief: {taken}</Link> : <button className="btn primary" disabled title="Add suggestions to the brief first"><Icon n="file" />Brief is empty</button>)}</div></header>
    {run.state === 'failed' && <section className="card pad fail"><h2>The analysis failed</h2><p>{run.error}</p></section>}
    {(run.state === 'queued' || run.state === 'running') && <section className="card pad work" aria-live="polite"><h2>{run.stage || 'Analyzing'}</h2><p className="muted">{run.kind === 'path' ? 'This usually takes two or three minutes: we study the ad, then the page, then both together.' : 'This usually takes less than a minute.'} You can close the page, the analysis will go on.</p><div className="track"><span /></div></section>}
    {run.state === 'done' && run.result && (run.result.path ? <PathBody run={run} decide={decide} /> : run.result.creative ? <CreativeBody run={run} decide={decide} /> : <Body run={run} decide={decide} />)}
  </div>;
}

function Body({ run, decide }: { run: Run; decide: Decide }) {
  const r = run.result!, { api } = useApp(), [screen, setScreen] = useState<number | null>(null), [active, setActive] = useState(r.findings[0]?.id ?? ''), [zoom, setZoom] = useState<Finding | null>(null), list = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => screen === null ? r.findings : r.findings.filter(f => f.screen === screen), [r.findings, screen]);
  const cur = r.findings.find(f => f.id === active), page = r.screens[screen ?? cur?.screen ?? 0];
  const jump = (f: Finding) => { setScreen(null); setActive(f.id); requestAnimationFrame(() => document.getElementById(`f-${f.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })); };
  useEffect(() => {
    // Снимок слева следует за карточкой, которую сейчас читают.
    const io = new IntersectionObserver(es => { const e = es.filter(e => e.isIntersecting).at(-1); if (e) setActive((e.target as HTMLElement).id.slice(2)); }, { root: document.getElementById('view'), rootMargin: '-30% 0px -60% 0px' });
    list.current?.querySelectorAll('article').forEach(a => io.observe(a)); return () => io.disconnect();
  }, [shown.length, screen]);
  const ok = r.checks.filter(c => c.ok).length, top = r.findings.filter(f => f.status !== 'dismissed').slice(0, 3);
  return <>
    {r.findings.length > 0 && <div className="lead"><section className="card pad"><h2>Start with these</h2><ol className="first">{top.map(f => <li key={f.id}><button onClick={() => jump(f)}><span className="pin">{f.n}</span><span><b>{f.title}</b><small>{f.replace}</small></span><Icon n="right" /></button></li>)}</ol></section>
      <section className="card pad"><h2>Checks</h2><p className="score"><b>{ok}</b> of {r.checks.length} passed</p><div className="meter" aria-hidden="true"><span style={{ width: `${ok / Math.max(1, r.checks.length) * 100}%` }} /></div><p className="muted">This is the share of rules passed, not the chance of a sale. Only a test on your visitors shows whether sales grow.</p>
        <details><summary>Show all checks</summary><ul className="checks">{[...r.checks].sort((a, b) => +a.ok - +b.ok).map((c, i) => <li key={i} className={c.ok ? 'ok' : 'no'}><Icon n={c.ok ? 'check' : 'x'} />{c.name}<span className="sr">{c.ok ? ': passed' : ': failed'}</span></li>)}</ul></details></section></div>}
    <TrafficCard run={run} />
    {run.kind === 'funnel' && <Funnel run={run} pick={setScreen} screen={screen} />}
    {run.kind === 'quiz' && <Strip run={run} pick={setScreen} screen={screen} />}
    {run.profile.about && <details className="card pad about"><summary>How it works, in your words</summary><p>{run.profile.about}</p>{r.ai !== 'ok' && !api.showcase && <small>Claude did not take part this time, so your explanation went only into the brief and did not affect the suggestions.</small>}</details>}
    {(r.notes.length > 0 || r.ai !== 'ok') && <ul className="notes">{r.notes.map(n => <li key={n}>{n}</li>)}{r.ai === 'off' && !api.showcase && <li>We checked the measurable rules. The wording itself was not reviewed by Claude this time.</li>}{r.ai === 'failed' && <li>Claude did not respond, so you see only the rule checks. Click “Run again” to retry.</li>}</ul>}
    {!r.findings.length ? <section className="card pad"><h2>No weak spots found</h2><p className="muted">All checks passed. From here only data helps: a test or recordings of real visitors.</p></section>
      : <><div className="lh"><h2>{screen === null ? 'What to fix' : r.screens[screen].title}</h2><span className="muted">{adviceWord(shown.length)}</span>{screen !== null && <button className="btn" onClick={() => setScreen(null)}>Show all</button>}</div>
        <div className="split"><PageMap run={run} page={page} active={active} pick={jump} />
          <div className="list" ref={list}>{shown.map(f => <Card key={f.id} run={run} f={f} decide={decide} zoom={() => setZoom(f)} many={run.kind !== 'landing'} />)}{!shown.length && <p className="card pad muted">No weak spots found on this screen.</p>}</div></div></>}
    {zoom && <Zoom run={run} f={zoom} close={() => setZoom(null)} />}
  </>;
}

/** Это кадр рекламы, а не снимок страницы: новой версии мы не рисуем. */
const onAd = (run: { kind?: Run['kind'] }, s?: Screen) => run.kind === 'creative' || s?.side === 'ad';

/** Снимок страницы целиком. Номера совпадают с карточками справа. */
export function PageMap({ run, page, active, pick }: { run: Run; page: Screen; active: string; pick: (f: Finding) => void }) {
  const { api } = useApp(), box = useRef<HTMLDivElement>(null), mine = run.result!.findings.filter(f => f.screen === page.n), cur = mine.find(f => f.id === active);
  useEffect(() => { const b = box.current; if (b && cur && page.w) b.scrollTo({ top: Math.max(0, cur.box.y * b.clientWidth / page.w - 90), behavior: 'smooth' }); }, [cur, page]);
  const spots: { f: Finding; x: number; y: number }[] = [];
  for (const f of [...mine].sort((a, b) => a.box.y - b.box.y)) { const y = Math.min(f.box.y, page.h - 20) / page.h * 100; let x = 0; while (spots.some(s => s.x === x && Math.abs(s.y - y) * page.h / 100 < 34 * page.w / 300)) x++; spots.push({ f, x, y }); }
  return <aside className="map card"><div className="mh"><b>{page.title}</b><span className="muted">{adviceWord(mine.length)}</span></div>
    {page.file ? <div className="mv" ref={box} tabIndex={0} aria-label={`Screenshot: ${page.title}`}><div className="mi"><img src={api.file(run.id, page.file)} width={page.w} height={page.h} alt={`Screenshot of “${page.title}”`} />
      {cur && <i className="hl" style={{ left: `${cur.box.x / page.w * 100}%`, top: `${cur.box.y / page.h * 100}%`, width: `${cur.box.w / page.w * 100}%`, height: `${Math.min(cur.box.h, page.h - cur.box.y) / page.h * 100}%` }} />}
      {spots.map(({ f, x, y }) => <button key={f.id} className={`pin${f.id === active ? ' on' : ''}`} style={onAd(run, page) ? { left: `clamp(4px, calc(${(f.box.x + f.box.w) / page.w * 100}% - ${13 + x * 30}px), calc(100% - 30px))`, top: `clamp(4px, calc(${f.box.y / page.h * 100}% - 13px), calc(100% - 30px))` } : { left: 8 + x * 30, top: `calc(${y}% + 6px)` }} aria-label={`Suggestion ${f.n}: ${f.title}`} onClick={() => pick(f)}>{f.n}</button>)}</div></div>
      : <p className="muted pad">This step has no link, so there is no screenshot.</p>}</aside>;
}

export function Pic({ run, shot, kind, label, open }: { run: { id: string }; shot: Shot; kind: 'bad' | 'good'; label: string; open?: () => void }) {
  const { api } = useApp(), p = (v: number, all: number) => `${v / all * 100}%`;
  const img = <span className="sh"><img src={api.file(run.id, shot.file)} width={shot.w} height={shot.h} alt={label} loading="lazy" />{shot.marks.map((m, i) => <i key={i} className={shot.gap ? 'gapline' : 'mark-box'} style={{ left: p(m.x, shot.w), top: p(m.y, shot.h), width: p(m.w, shot.w), height: shot.gap ? 0 : p(m.h, shot.h) }}>{shot.gap && <em>nothing here</em>}</i>)}</span>;
  return open ? <button className={`pb ${kind}`} onClick={open} aria-label={`${label}. Enlarge`}>{img}</button> : <div className={`pb ${kind}`}>{img}</div>;
}
const goodLabel = (f: Finding) => f.skipTo !== undefined ? 'Straight to the next screen' : f.after && !f.after.marks.length ? 'Extras removed' : '';

export function Pair({ run, f, open }: { run: { id: string; kind?: Run['kind']; result?: Run['result'] }; f: Finding; open?: () => void }) {
  // Новый креатив мы не рисуем: показываем только место, а что сделать, написано ниже.
  if (onAd(run, run.result?.screens[f.screen])) return <div className="one"><Pic run={run} shot={f.before} kind="bad" label={f.title} open={open} /></div>;
  return <div className={`pair${f.before.w > 500 ? ' wide' : ''}`}>
    <figure className="bad"><figcaption><Icon n="x" />Now</figcaption><Pic run={run} shot={f.before} kind="bad" label={`Now: ${f.title}`} open={open} /></figure>
    <figure className="good"><figcaption><Icon n="check" />Better{goodLabel(f) && <span>{goodLabel(f)}</span>}</figcaption>{f.after ? <Pic run={run} shot={f.after} kind="good" label={`Better: ${f.replace}`} open={open} /> : <div className="noshot"><p><b>We need your data</b>We don’t draw this one, so as not to make anything up. What to do is described below.</p></div>}</figure></div>;
}

export function Card({ run, f, decide, zoom, many }: { run: Run; f: Finding; decide: Decide; zoom: () => void; many: boolean }) {
  const [asked, setAsked] = useState(false), cert = CERT[f.certainty], page = run.result!.screens[f.screen], ad = onAd(run, page);
  if (f.status === 'dismissed') return <article id={`f-${f.id}`} className="card off"><span className="pin">{f.n}</span><span><b>{f.title}</b>{asked ? <small className="why-not">Why? {REASONS.map(r => <button key={r} className="btn" onClick={() => { decide(f, 'dismissed', r); setAsked(false); }}>{r}</button>)}</small> : <small>Marked as not relevant</small>}</span><button className="btn" onClick={() => decide(f, 'new')}>Bring back</button></article>;
  const taken = f.status === 'accepted' || f.status === 'done';
  return <article id={`f-${f.id}`} className={`card adv${taken ? ' taken' : ''}${ad ? ' ad' : ''}`}>
    <header><span className="pin">{f.n}</span><div><h3>{f.title}</h3><p className="meta"><span className={`lv ${f.level}`}>{LEVEL[f.level]}</span><span className="pill" title={cert[1]}>{cert[0]}</span>{f.rule.startsWith('link-') && <span className="pill blue">Connection</span>}{f.by === 'ai' && <span className="pill blue">Claude</span>}<span className="muted">{[many && page.title, f.where !== page.title && f.where].filter(Boolean).join(', ')}</span></p></div></header>
    <Pair run={run} f={f} open={zoom} />
    <dl className="fix"><div className="rm"><dt><Icon n="minus" />{ad ? 'Now' : 'Remove'}</dt><dd>{f.remove}</dd></div><div className="add"><dt><Icon n="plus" />{ad ? 'Change to' : 'Replace with'}</dt><dd>{f.replace}</dd></div><div className="why"><dt><Icon n="bulb" />Why</dt><dd>{f.why}</dd></div></dl>
    {f.facts?.map(x => <p key={x.text} className="fact"><Icon n="globe" /><span>{x.text} <a href={x.source.url} target="_blank" rel="noreferrer">{x.source.name}</a></span></p>)}
    <p className="ev">{f.evidence.map(([k, v]) => <span key={k}>{k}: <b>{v}</b></span>)}{f.factor && <span className="fac">{f.factor}</span>}</p>
    <footer><span className="src muted">{f.source ? <>Source: <a href={f.source.url} target="_blank" rel="noreferrer">{f.source.name}</a></> : f.certainty === 'fact' ? ad ? 'Measured on your file' : 'Measured on your page' : 'Practitioner experience. Run a test'}</span>
      <button className="btn" onClick={() => { setAsked(true); decide(f, 'dismissed'); }}>Not relevant</button>
      {taken ? <button className="btn on" onClick={() => decide(f, 'new')} title="Remove from the brief"><Icon n="check" />In the brief</button> : <button className="btn primary" onClick={() => decide(f, 'accepted')}><Icon n="plus" />Add to brief</button>}</footer></article>;
}

export function Zoom({ run, f, close }: { run: { id: string; kind?: Run['kind']; result?: Run['result'] }; f: Finding; close: () => void }) {
  const d = useRef<HTMLDialogElement>(null); useEffect(() => { d.current?.showModal(); }, []);
  return <dialog className="zoom" ref={d} onClose={close} onClick={e => { if (e.target === d.current) d.current?.close(); }} aria-label={f.title}><header><h2>{f.title}</h2><button className="btn icon" onClick={() => d.current?.close()} aria-label="Close"><Icon n="x" /></button></header><Pair run={run} f={f} /></dialog>;
}

export function Strip({ run, pick, screen }: { run: Run; pick: (n: number | null) => void; screen: number | null }) {
  const { api } = useApp(), r = run.result!, intro = r.path?.to === 'onboarding';
  return <section className="card pad"><h2>The path through the {intro ? 'onboarding' : 'quiz'}</h2><p className="muted">Click a screen to see only its suggestions.</p><div className="strip" role="group" aria-label="Screens">{r.screens.filter(s => s.side !== 'ad').map(s => { const n = r.findings.filter(f => f.screen === s.n && f.status !== 'dismissed').length; return <button key={s.n} aria-pressed={screen === s.n} className={n ? 'has' : ''} onClick={() => pick(screen === s.n ? null : s.n)}><span className="th"><img src={api.file(run.id, s.file)} alt="" loading="lazy" />{n > 0 && <i className="pin">{n}</i>}</span><b>{s.title}</b><small>{n ? adviceWord(n) : 'all good'}</small></button>; })}</div></section>;
}

/** Карта воронки: сколько людей на каждом шаге, где потеряли больше всего и что это значит в заказах. */
function Funnel({ run, pick, screen }: { run: Run; pick: (n: number | null) => void; screen: number | null }) {
  const { api } = useApp(), r = run.result!, v = r.screens.map(s => s.visits), d = drops(v), w = worstStep(v), max = Math.max(...v.map(x => x ?? 0), 1), first = v[0], last = v.at(-1);
  const plus = w ? gain(v, w.at) : null, price = run.profile.price, few = w && (v[w.at + 1] ?? 0) < FEW;
  return <section className="card pad fun"><h2>{w ? `Weak spot: ${r.screens[w.at].title} → ${r.screens[w.at + 1].title}` : 'Funnel map'}</h2>
    <p className="muted">{w ? `${num(w.share * 100)} of every 100 people stop here, fewer on the other steps. That is why suggestions for “${r.screens[w.at].title}” come first.` : 'Add the number of visitors on each step and we will show where you lose the most.'}</p>
    <ol className="fsteps">{r.screens.map((s, i) => { const n = r.findings.filter(f => f.screen === i && f.status !== 'dismissed').length, x = d[i], bad = w?.at === i; return <li key={i}>
      <button className="fs" aria-pressed={screen === i} onClick={() => pick(screen === i ? null : i)} title={s.visits !== null && first ? `${s.title}: ${num(s.visits)}, ${num(s.visits / first * 100, 1)}% of the first step` : s.title}><span className="ft">{s.file ? <img src={api.file(run.id, s.file)} alt="" loading="lazy" /> : <Icon n="check" />}</span><span className="fn"><b>{s.title}</b><small>{s.file ? n ? adviceWord(n) : 'all good' : 'no screenshot'}</small></span><span className="fb"><i style={{ width: `${(s.visits ?? 0) / max * 100}%` }} /><em>{s.visits === null ? 'no data' : num(s.visits)}</em></span></button>
      {i < r.screens.length - 1 && <p className={`loss${bad ? ' worst' : ''}`}>{x ? <>{bad && <Icon n="alert" />}{plural(x.lost, 'person', 'people')} left, {num(x.rate * 100)}%{bad && <b>The biggest share of losses</b>}</> : 'Can’t calculate the loss: numbers are missing or went up'}</p>}</li>; })}</ol>
    {w && plus !== null && plus >= .5 && last != null && <div className="what"><div><small>If you keep 10 of every 100 people who leave at this step</small><b>+{plural(Math.round(plus), 'order', 'orders')} a month</b></div>{price && <div><small>In money at {cash(price, run.profile.currency)}</small><b>+{cash(Math.round(plus) * price, run.profile.currency)}</b></div>}<p className="muted">This is an estimate, not a promise: it assumes the later steps stay the same.{few ? ' Fewer than 100 people reach the next step, so the figure is very rough.' : ''}</p></div>}
  </section>;
}
