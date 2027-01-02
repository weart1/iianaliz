import { useState } from 'react';
import type { Finding, Path, People, Run, Screen, Side, Status } from '../engine/types';
import { DEST_NAME, GENDER, ageText, score, spendText, together } from '../engine/spots';
import { adviceWord, useApp } from './ctx';
import { TrafficCard } from './cabinet';
import { AdText } from './copy';
import { Ages, FirstSeconds, Strength } from './creative';
import { Icon } from './icons';
import { Card, PageMap, Strip, Zoom } from './report';

const STAGE: Record<Path['journey'][number]['stage'], string> = { ad: 'Sees the ad', click: 'Clicks', first_screen: 'Lands on the page', next_step: 'Decides what to do' };
const RISK = { none: ['Goes on', 'check'], some: ['May leave', 'alert'], high: ['Likely to leave', 'x'] } as const;
const FIRST = { ad: 'Change the ad first', page: 'Change the page first', both: 'Change both together', none: 'The path holds together' };
const Bars = ({ v }: { v: number }) => <span className="mb" aria-hidden="true">{[1, 2, 3, 4, 5].map(i => <i key={i} className={i <= v ? 'on' : ''} />)}</span>;

function Who({ name, a }: { name: string; a: People }) {
  return <div className="side-who"><h3>{name}</h3>{a.who && <p>{a.who}</p>}<dl><div><dt>Age</dt><dd>{ageText(a.ages)}</dd></div></dl><Ages fit={a.ages} /><dl><div><dt>Gender</dt><dd>{GENDER[a.gender + 2]}</dd></div><div><dt>Spending level</dt><dd>{spendText(a.spend)}</dd></div></dl></div>;
}

/** Реклама и страница как один путь: общая оценка, мысли человека, связи, две аудитории и единый список правок. */
export function PathBody({ run, decide }: { run: Run; decide: (f: Finding, s: Status, reason?: string) => void }) {
  const { api } = useApp(), r = run.result!, c = r.creative!, p = r.path!, to = DEST_NAME[p.to].toLowerCase(), ad = r.screens[0], pages = r.screens.filter(s => s.side === 'page'), land = pages[0];
  const [show, setShow] = useState<'all' | Side | number>('all'), [active, setActive] = useState(r.findings[0]?.id ?? ''), [at, setAt] = useState(r.findings[0]?.screen ?? 0), [zoom, setZoom] = useState<Finding | null>(null);
  const link = (f: Finding) => f.rule.startsWith('link-'), fits = (f: Finding, s: typeof show) => s === 'all' || (typeof s === 'number' ? f.screen === s : s === 'link' ? link(f) : r.screens[f.screen].side === s), list = r.findings.filter(f => fits(f, show)), total = together(p.threads);
  const look = (f: Finding) => { setActive(f.id); setAt(f.screen); }, pick = (s: typeof show) => { setShow(s); const f = r.findings.find(f => fits(f, s)); if (f) look(f); else if (typeof s === 'number') setAt(s); };
  const jump = (f: Finding) => { look(f); document.getElementById(`f-${f.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const marks = (s: Side) => { const all = r.checks.filter(x => x.side === s); return { ok: all.filter(x => x.ok).length, all }; }, page = marks('page');
  const shot = (s: Screen, cut: boolean) => <span className={`frame${cut ? ' cut' : ''}`}><img src={api.file(run.id, s.file)} width={s.w} height={s.h} alt={cut ? `First screen of the ${to}` : 'Your ad'} /></span>;
  const top = r.findings.filter(f => f.status !== 'dismissed').slice(0, 3);
  return <>
    <section className="card pad along"><div className="two"><figure>{shot(ad, false)}<figcaption>Ad</figcaption></figure><Icon n="arrow" /><figure>{shot(land, true)}<figcaption>{DEST_NAME[p.to]}</figcaption></figure></div>
      <div><h2>How the ad and the {to} work together</h2><p className="score"><b>{total}</b> of 100</p>{p.sum && <p className="who-line">{p.sum}</p>}
        <p className={`match ${p.first === 'none' ? 'yes' : 'partly'}`}><Icon n={p.first === 'none' ? 'check' : 'bulb'} /><span><b>{FIRST[p.first]}.</b> {p.firstWhy}</span></p>
        <dl className="apart"><div><dt>The ad on its own</dt><dd>{score(c.marks)} of 100</dd></div><div><dt>The {to} on its own</dt><dd>{page.ok} of {page.all.length} checks passed</dd></div></dl>
        <p className="muted fine">The score is the average of the connections below. It does not predict clicks or sales.</p></div></section>
    {p.journey.length > 0 && <section className="card pad"><h2>What a person thinks along the way</h2><ol className="walk">{p.journey.map(j => <li key={j.stage} className={j.risk}><small>{STAGE[j.stage]}</small><p>“{j.thought.replace(/^[“"]|[”"]$/g, '')}”</p><span className="rk"><Icon n={RISK[j.risk][1]} />{RISK[j.risk][0]}</span></li>)}</ol></section>}
    <section className="card pad"><h2>What connects them</h2><ul className="threads">{[...p.threads].sort((a, b) => (a.value || 9) - (b.value || 9)).map(t => <li key={t.id}><div className="tn"><b>{t.name}</b>{t.value ? <><span>{t.value} of 5</span><Bars v={t.value} /></> : <span>Can’t tell</span>}</div><dl><div><dt>The ad</dt><dd>{t.ad || <i>Says nothing</i>}</dd></div><div><dt>The {to}</dt><dd>{t.page || <i>Says nothing</i>}</dd></div></dl><p>{t.why}</p></li>)}</ul>
      {p.checks.length > 0 && <><h3 className="ms">Measured</h3><ul className="checks">{p.checks.map(x => <li key={x.rule} className={x.ok ? 'ok' : 'no'}><Icon n={x.ok ? 'check' : 'x'} />{x.name}<span className="sr">{x.ok ? ': passed' : ': failed'}</span></li>)}</ul></>}</section>
    <section className="card pad"><h2>Who each side speaks to</h2><div className="whos"><Who name="The ad attracts" a={c.audience} /><Who name={`The ${to} speaks to`} a={p.audience} />{run.profile.audience && <div className="side-who own"><h3>You want</h3><p>{run.profile.audience}</p>{c.match.why && <p className="muted">{c.match.why}</p>}</div>}</div>{p.gap && <p className="match partly"><Icon n="users" /><span>{p.gap}</span></p>}
      {c.limited && <p className="match unknown"><Icon n="shield" /><span>Ads for housing, jobs and financial products have targeting limits by age and gender in the United States and some other countries. Check the platform’s rules before choosing an audience.</span></p>}<p className="muted fine">This is a reading of the ad and the page, not statistics. Compare it with the age and gender report in your ads account.</p></section>
    <AdText copy={c.copy} input={c.input} link />
    {pages.length > 1 && <Strip run={run} pick={n => pick(n ?? 'all')} screen={typeof show === 'number' ? show : null} />}
    <TrafficCard run={run} />
    {r.notes.length > 0 && <ul className="notes">{r.notes.map(n => <li key={n}>{n}</li>)}</ul>}{r.ai === 'failed' && <ul className="notes"><li>Claude compared the ad with the page but did not finish reading the page’s other texts. Click “Run again” to retry.</li></ul>}
    <div className="lh"><h2>What to change</h2><span className="muted">{adviceWord(list.length)}</span></div>
    {top.length > 0 && show === 'all' && <section className="card pad"><h3 className="h3">Start with these</h3><ol className="first">{top.map(f => <li key={f.id}><button onClick={() => jump(f)}><span className="pin">{f.n}</span><span><b>{f.title}</b><small>{f.replace}</small></span><Icon n="right" /></button></li>)}</ol></section>}
    <div className="seg small frames" role="group" aria-label="What to show">{([['all', 'Everything'], ['link', 'Connection'], ['page', DEST_NAME[p.to]], ['ad', 'Ad']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={show === k} onClick={() => pick(k)}>{t}: {r.findings.filter(f => fits(f, k)).length}</button>)}{typeof show === 'number' && <button type="button" aria-pressed="true" onClick={() => pick('all')}>{r.screens[show].title}<Icon n="x" /></button>}</div>
    <div className="split"><PageMap run={run} page={r.screens[at]} active={active} pick={jump} /><div className="list">{list.map(f => <div key={f.id} onPointerEnter={() => look(f)} onFocus={() => look(f)}><Card run={run} f={f} decide={decide} zoom={() => setZoom(f)} many /></div>)}{!list.length && <p className="card pad muted">Nothing to fix here.</p>}</div></div>
    <details className="deep"><summary>More about the ad itself</summary><div className="lead half"><Strength marks={c.marks} /><div className="col"><FirstSeconds c={c} /></div></div></details>
    {zoom && <Zoom run={run} f={zoom} close={() => setZoom(null)} />}
  </>;
}
