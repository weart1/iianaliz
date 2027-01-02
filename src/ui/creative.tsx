import { useEffect, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import type { Creative, Dest, Device, Finding, Frame, Mark, Run, Spot, Status } from '../engine/types';
import { AGES, DEST_NAME, FIT, GENDER, SPEND, SPOTS, ageText, score, spendText } from '../engine/spots';
import { Link, adviceWord, useApp, useData } from './ctx';
import { AdText } from './copy';
import { Icon } from './icons';
import { Flag } from './picker';
import { placeOf } from './places';
import { Card, PageMap, Zoom } from './report';
import { Voice } from './voice';

const MAX = 6, SIDE = 1568, WEIGHT = 4_300_000;
type Shot = { blob: Blob; url: string; frame: Frame };
type Picked = { video: boolean; name: string; shots: Shot[] };

async function draw(src: CanvasImageSource, w: number, h: number, at?: number): Promise<Shot> {
  const k = Math.min(1, SIDE / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', .87)); if (!blob) throw new Error('Your browser could not read this file'); return { blob, url: URL.createObjectURL(blob), frame: { w, h, ...(at === undefined ? {} : { at }) } };
}
/** Видео остаётся на компьютере: на сервер уходят только кадры. Начало ролика важнее всего, поэтому там кадры чаще. */
async function film(file: File): Promise<Shot[]> {
  const v = document.createElement('video'), url = URL.createObjectURL(file), bad = () => new Error('Your browser could not open this video. Try MP4, or upload a screenshot of it');
  const once = (name: string) => new Promise<void>((ok, no) => { const t = setTimeout(() => no(bad()), 15_000); v.addEventListener(name, () => { clearTimeout(t); ok(); }, { once: true }); v.addEventListener('error', () => { clearTimeout(t); no(bad()); }, { once: true }); });
  try {
    v.muted = true; v.playsInline = true; v.preload = 'auto'; const loaded = once('loadeddata'); v.src = url; await loaded; const d = Number.isFinite(v.duration) ? v.duration : 0, out: Shot[] = [];
    const times = [0, 1, 3, d * .4, d * .7, d - .3].filter(t => t >= 0 && t <= Math.max(0, d - .05)).sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1] > .4);
    for (const t of times) { if (Math.abs(v.currentTime - t) > .01) { const there = once('seeked'); v.currentTime = t; await there; } out.push(await draw(v, v.videoWidth, v.videoHeight, Math.round(t * 10) / 10)); } return out;
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
}
async function read(files: File[]): Promise<Picked> {
  const video = files.find(f => f.type.startsWith('video/')); if (video) return { video: true, name: video.name, shots: await film(video) };
  const pics = files.filter(f => f.type.startsWith('image/')); if (!pics.length) throw new Error('Choose a picture or a video'); if (pics.length > MAX) throw new Error(`You can add up to ${MAX} pictures`);
  return { video: false, name: pics[0].name, shots: await Promise.all(pics.map(async f => { const b = await createImageBitmap(f).catch(() => { throw new Error('Your browser could not open this picture. Try JPG or PNG'); }); const s = await draw(b, b.width, b.height); b.close(); return s; })) };
}
/** По форме кадра угадываем, где его покажут. Человек может поправить. */
const guess = ({ w, h }: Frame): Spot => w / h < .7 ? 'story' : w / h <= 1.05 ? 'feed' : w / h > 1.85 ? 'display' : 'youtube';

const LEAD: Record<Dest, [string, string]> = {
  landing: ['Paste a link to the landing page', 'We capture the page people open after the click.'], quiz: ['Paste a link to the first screen of the quiz', 'We go through the questions like a regular visitor and never fill in contacts.'], onboarding: ['Paste a link to the first screen of the onboarding', 'It must open without signing in. We go screen by screen and stop where you ask for contacts or a payment.']
};
/** path: вместе с рекламой разбираем страницу, на которую она ведёт. */
export function NewCreative({ head, path }: { head: ReactNode; path?: boolean }) {
  const [to, setTo] = useState<Dest>('landing'), [url, setUrl] = useState(''), [device, setDevice] = useState<Device>('phone');
  const { api, go, say } = useApp(), [got, setGot] = useState<Picked | null>(null), [spot, setSpot] = useState<Spot>('feed'), [text, setText] = useState(''), [about, setAbout] = useState(''), [over, setOver] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState(''), input = useRef<HTMLInputElement>(null);
  const profile = useData(api.profile, 'profile').data, place = placeOf(profile?.country ?? '');
  useEffect(() => () => got?.shots.forEach(s => URL.revokeObjectURL(s.url)), [got]);
  const take = async (list: FileList | File[] | null) => { const files = [...list ?? []]; if (!files.length || busy) return; setError(''); setBusy('read'); try { const g = await read(files); setGot(g); setSpot(guess(g.shots[0].frame)); } catch (e) { setError(e instanceof Error ? e.message : 'We could not open this file'); } setBusy(''); if (input.current) input.current.value = ''; };
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (api.showcase) return say('The demo shows ready-made samples. Sign up to analyze your own ads'); if (!got) return setError('Add a picture or a video first'); if (path && !url.trim()) return setError('Paste a link to the page the ad leads to');
    if (got.shots.reduce((s, x) => s + x.blob.size, 0) > WEIGHT) return setError('These pictures are too heavy together. Add fewer of them');
    setBusy('send'); setError(''); try { const { id } = await api.createCreative({ spot, video: got.video, text, about, title: got.name.replace(/\.[^.]+$/, '').slice(0, 120), frames: got.shots.map(s => s.frame), ...(path ? { page: { to, url, device } } : {}) }, got.shots.map(s => s.blob)); go(`/run/${id}`); } catch (x) { setError(x instanceof Error ? x.message : 'Could not start the analysis'); setBusy(''); }
  };
  return <form className="card new" onSubmit={submit}>{head}
    <p className="muted hint">{path ? 'We follow the click: does the page keep the promise of the ad, do both speak to the same people, and what to change so that they work as one.' : 'We tell you who the ad will attract, how strong it is, what to change and what to write next to it.'}</p>
    <input ref={input} type="file" hidden multiple accept="image/*,video/*" onChange={e => void take(e.target.files)} />
    <div className={`dropz${over ? ' over' : ''}${got ? ' has' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      {got ? <><div className="thumbs">{got.shots.map((s, i) => <span key={s.url}><img src={s.url} alt={`Frame ${i + 1}`} />{s.frame.at !== undefined && <small>{s.frame.at} s</small>}</span>)}</div><div className="dz-row"><span className="muted">{got.name}{got.video && '. The video stays with you, we take only these frames'}</span><button type="button" className="btn" disabled={!!busy} onClick={() => input.current?.click()}>Replace</button></div></>
        : <button type="button" className="dz-b" disabled={!!busy} onClick={() => input.current?.click()}><Icon n="upload" /><b>{busy === 'read' ? 'Opening the file' : 'Add a picture or a video'}</b><small>Drop it here or click. For a carousel, add up to {MAX} pictures</small></button>}</div>
    <div className="spots"><b id="spot">Where it will run</b><div className="seg small" role="group" aria-labelledby="spot">{(Object.keys(SPOTS) as Spot[]).map(k => <button key={k} type="button" aria-pressed={spot === k} onClick={() => setSpot(k)}>{{ feed: 'Instagram, Facebook feed', story: 'Stories, Reels, TikTok', youtube: 'YouTube', display: 'Google Display' }[k]}</button>)}</div></div>
    <label className="adtext">Text next to the ad <span className="muted">optional</span><textarea className="area" rows={2} maxLength={2000} value={text} placeholder="The headline and caption people see with the picture. Leave it empty and we will write one" onChange={e => setText(e.target.value)} /></label>
    {path && <div className="spots lead-to"><b id="to">Where it leads</b><div className="seg small" role="group" aria-labelledby="to">{(Object.keys(DEST_NAME) as Dest[]).map(k => <button key={k} type="button" aria-pressed={to === k} onClick={() => setTo(k)}>{DEST_NAME[k]}</button>)}</div>
      <input className="url" inputMode="url" autoComplete="url" aria-label="Link to the page" placeholder={LEAD[to][0]} value={url} onChange={e => setUrl(e.target.value)} /><p className="muted fine">{LEAD[to][1]}</p></div>}
    <Voice label="Explain the ad" hint="Who you want to reach and where the ad leads. For example: for people who work from home, leads to the trial set page." value={about} onChange={setAbout} />
    {path && <p className="muted fine">Uses 2 pages of your plan: one for the ad and one for the page.</p>}
    {error && <p className="err" role="alert">{error}</p>}
    <div className="row">{path && <div className="seg small" role="group" aria-label="Device"><button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')}><Icon n="phone" />Phone</button><button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}><Icon n="screen" />Desktop</button></div>}<Link to="/market" className="mk">{place && profile?.product ? <Flag of={place} /> : <Icon n="globe" />}{profile?.product ? [profile.country, profile.product].filter(Boolean).join(', ') : 'Set your market and product'}</Link>
      <button className="btn primary" disabled={!!busy}>{busy === 'send' ? 'Starting' : 'Analyze'}<Icon n="arrow" /></button></div>
  </form>;
}

const MATCH = { yes: ['Matches your audience', 'check'], partly: ['Partly matches your audience', 'alert'], no: ['Does not match your audience', 'x'], unknown: ['', 'users'] } as const;
const Tile = ({ name, value, why, children }: { name: string; value: string; why: string; children: ReactNode }) => <div className="tile"><small>{name}</small><b>{value}</b>{children}<p>{why}</p></div>;

export const Ages = ({ fit }: { fit: number[] }) => <ul className="ages" aria-label="Fit by age">{AGES.map((x, i) => <li key={x} title={`${x}: ${FIT[fit[i]]}`}><span className="ab"><i className={fit[i] === Math.max(...fit) ? 'top' : ''} style={{ height: `${Math.max(4, fit[i] / 3 * 100)}%` }} /></span><small>{x}</small><span className="sr">: {FIT[fit[i]]}</span></li>)}</ul>;
export const Strength = ({ marks }: { marks: Mark[] }) => <section className="card pad"><h2>How strong it is</h2><p className="score"><b>{score(marks)}</b> of 100</p><ul className="marks">{marks.map(x => <li key={x.name}><span className="mn"><b>{x.name}</b><span>{x.value} of 5</span></span><span className="mb" aria-hidden="true">{[1, 2, 3, 4, 5].map(i => <i key={i} className={i <= x.value ? 'on' : ''} />)}</span><small>{x.why}</small></li>)}</ul><p className="muted fine">The average of the six marks above. It does not predict clicks or sales.</p></section>;
export const FirstSeconds = ({ c }: { c: Creative }) => <section className="card pad"><h2>In the first two seconds</h2><dl className="secs"><div><dt>People notice</dt><dd>{c.seen}</dd></div><div><dt>People understand</dt><dd>{c.message}</dd></div></dl></section>;

export function CreativeBody({ run, decide }: { run: Run; decide: (f: Finding, s: Status, reason?: string) => void }) {
  const { api } = useApp(), r = run.result!, c = r.creative!, a = c.audience, [active, setActive] = useState(r.findings[0]?.id ?? ''), [at, setAt] = useState(r.findings[0]?.screen ?? 0), [zoom, setZoom] = useState<Finding | null>(null), ok = r.checks.filter(x => x.ok).length, m = MATCH[c.match.level];
  const jump = (f: Finding) => { setActive(f.id); setAt(f.screen); document.getElementById(`f-${f.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  return <>
    <section className="card pad aud"><div className="pic-side"><img src={api.file(run.id, r.screens[0].file)} width={r.screens[0].w} height={r.screens[0].h} alt="Your ad" /></div><div><h2>Who this ad will attract</h2>{a.who && <p className="who-line">{a.who}</p>}
      <div className="tiles">
        <Tile name="Age" value={ageText(a.ages)} why={a.ageWhy}><Ages fit={a.ages} /></Tile>
        <Tile name="Gender" value={GENDER[a.gender + 2]} why={a.genderWhy}><div className="gen" aria-hidden="true"><div>{GENDER.map((x, i) => <i key={x} className={i === a.gender + 2 ? 'on' : ''} title={x} />)}</div><p><small>Women</small><small>Men</small></p></div></Tile>
        <Tile name="Spending level" value={spendText(a.spend)} why={a.spendWhy}><div className="spd" aria-hidden="true">{SPEND.map((x, i) => <span key={x} className={i >= a.spend[0] && i <= a.spend[1] ? 'on' : ''}><i /><small>{x}</small></span>)}</div></Tile>
      </div>
      {m[0] && <p className={`match ${c.match.level}`}><Icon n={m[1]} /><span><b>{m[0]}.</b> {c.match.why}</span></p>}
      {c.match.level === 'unknown' && <p className="match unknown"><Icon n="users" /><span>Tell us who buys from you, and we will compare. <Link to="/market" className="text">Describe your buyers</Link></span></p>}
      <dl className="more">{a.interests.length > 0 && <div><dt>Interests</dt><dd className="chips">{a.interests.map(x => <span key={x} className="pill">{x}</span>)}</dd></div>}{a.miss && <div><dt>Less suited for</dt><dd>{a.miss}</dd></div>}</dl>
      {c.limited && <p className="match unknown"><Icon n="shield" /><span>Ads for housing, jobs and financial products have targeting limits by age and gender in the United States and some other countries. Use this to shape the message, and check the platform’s rules before choosing an audience.</span></p>}
      <p className="muted fine">This is a reading of the ad itself, not statistics. After launch, compare it with the age and gender report in your ads account.</p></div></section>
    <div className="lead half"><Strength marks={c.marks} />
      <div className="col"><FirstSeconds c={c} />
        <section className="card pad"><h2>Measured</h2><p className="score"><b>{ok}</b> of {r.checks.length} passed</p><ul className="checks">{[...r.checks].sort((x, y) => +x.ok - +y.ok).map(x => <li key={x.rule} className={x.ok ? 'ok' : 'no'}><Icon n={x.ok ? 'check' : 'x'} />{x.name}<span className="sr">{x.ok ? ': passed' : ': failed'}</span></li>)}</ul></section></div></div>
    {r.notes.length > 0 && <ul className="notes">{r.notes.map(n => <li key={n}>{n}</li>)}</ul>}
    <div className="lh"><h2>What to change</h2><span className="muted">{adviceWord(r.findings.length)}</span></div>
    {r.screens.length > 1 && <div className="seg small frames" role="group" aria-label="Frames">{r.screens.map(s => <button key={s.n} type="button" aria-pressed={at === s.n} onClick={() => { setAt(s.n); setActive(r.findings.find(f => f.screen === s.n)?.id ?? ''); }}>{s.title}</button>)}</div>}
    <div className="split cr"><PageMap run={run} page={r.screens[at]} active={active} pick={jump} /><div className="list">{r.findings.map(f => <div key={f.id} onPointerEnter={() => { setActive(f.id); setAt(f.screen); }} onFocus={() => { setActive(f.id); setAt(f.screen); }}><Card run={run} f={f} decide={decide} zoom={() => setZoom(f)} many={r.screens.length > 1} /></div>)}{!r.findings.length && <p className="card pad muted">Nothing important to fix. Launch it and compare it with another version.</p>}</div></div>
    <AdText copy={c.copy} input={c.input} />
    {c.variants.length > 0 && <><div className="lh"><h2>Versions to test</h2><span className="muted">Each one speaks to a different part of your audience</span></div><div className="vars">{c.variants.map(v => <section key={v.headline} className="card pad"><small>{v.who}</small><h3>{v.headline}</h3><p><b>In the picture.</b> {v.picture}</p><p className="muted">{v.why}</p></section>)}</div></>}
    {zoom && <Zoom run={run} f={zoom} close={() => setZoom(null)} />}
  </>;
}
