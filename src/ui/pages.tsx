import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Finding, Kind, Profile, Run } from '../engine/types';
import { brief } from '../engine/brief';
import { load, num } from '../engine/words';
import { KIND, LEVEL, Link, adviceWord, useApp, useData, when } from './ctx';
import { DropProduct } from './cabinet';
import { Icon } from './icons';
import { RunTable } from './home';
import { Flag, Picker } from './picker';
import { findLangs, findPlaces, placeOf, type Place } from './places';

const TITLES: Record<string, string> = { '': 'Analyses', landing: 'Landing pages', quiz: 'Quizzes', funnel: 'Funnels', creative: 'Ad creatives', path: 'Ads with pages' };
const Empty = ({ t, d, to, b }: { t: string; d: string; to: string; b: string }) => <section className="card pad empty"><h2>{t}</h2><p className="muted">{d}</p><Link to={to} className="btn primary">{b}</Link></section>;
const busy = (r: Run[]) => r.some(x => x.state === 'queued' || x.state === 'running') ? 2000 : false as const;
const RANK = { high: 3, medium: 2, low: 1 };

export function Runs({ kind }: { kind: Kind | '' }) {
  const { api } = useApp(), q = useData(api.runs, 'runs', busy), list = q.data?.filter(r => !kind || r.kind === kind);
  return <div className="wrap"><div className="ph"><h1 className="page-title">{TITLES[kind] ?? 'Analyses'}</h1><Link to={kind ? `/new/${kind}` : '/new'} className="btn primary"><Icon n="plus" />New analysis</Link></div>
    {q.error && <p className="err">{q.error}</p>}{list && (list.length ? <div className="card"><RunTable runs={list} /></div> : <Empty t="Nothing here yet" d={kind === 'creative' ? 'Add a picture or a video and see who it will attract and what to change.' : kind === 'path' ? 'Add an ad and a link to its page, and see whether they work as one.' : 'Paste a link and in a minute you will see what to fix and how.'} to={kind ? `/new/${kind}` : '/new'} b={kind === 'creative' || kind === 'path' ? 'Analyze an ad' : 'Analyze a page'} />)}</div>;
}

export function Ideas() {
  const { api } = useApp(), q = useData(api.runs, 'runs', busy), [tab, setTab] = useState<'new' | 'accepted' | 'dismissed'>('new');
  const all = (q.data ?? []).flatMap(run => (run.result?.findings ?? []).map(f => ({ run, f }))), rows = all.filter(x => tab === 'accepted' ? x.f.status === 'accepted' || x.f.status === 'done' : x.f.status === tab).sort((a, b) => RANK[b.f.level] - RANK[a.f.level] || a.f.n - b.f.n);
  return <div className="wrap"><h1 className="page-title">Suggestions</h1>{q.data && (!all.length ? <Empty t="No suggestions yet" d="They appear after your first analysis." to="/new" b="Analyze a page" /> : <div className="card"><div className="tabs" role="group" aria-label="Status">{([['new', 'New'], ['accepted', 'In a brief'], ['dismissed', 'Not relevant']] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
    {rows.length ? <ul className="ideas">{rows.map(({ run, f }) => <li key={run.id + f.id}><Link to={`/run/${run.id}`}><Mini run={run} f={f} /><span className="tx"><b>{f.title}</b><small>{f.replace}</small></span><span className="rt"><span className={`lv ${f.level}`}>{LEVEL[f.level]}</span><small>{run.title}</small></span></Link></li>)}</ul> : <p className="pad muted">This list is empty.</p>}</div>)}</div>;
}
const Mini = ({ run, f }: { run: Run; f: Finding }) => { const { api } = useApp(); return <span className="mini"><img src={api.file(run.id, f.before.file)} alt="" loading="lazy" />{f.after && <img src={api.file(run.id, f.after.file)} alt="" loading="lazy" />}</span>; };
const chosen = (r: Run) => (r.result?.findings ?? []).filter(f => f.status === 'accepted' || f.status === 'done');

export function Briefs() {
  const { api } = useApp(), q = useData(api.runs, 'runs'), list = q.data?.filter(r => chosen(r).length);
  return <div className="wrap"><h1 className="page-title">Briefs</h1>{list && (list.length ? <div className="card tw"><table><thead><tr><th>Brief</th><th>Type</th><th>Changes</th><th>When</th></tr></thead><tbody>{list.map(r => <tr key={r.id}><td><Link to={`/brief/${r.id}`} className="open">{r.title}</Link></td><td>{KIND[r.kind]}</td><td>{chosen(r).length}</td><td className="muted">{when(r.createdAt)}</td></tr>)}</tbody></table></div> : <Empty t="No briefs yet" d="Open an analysis and click “Add to brief” on the suggestions you like. The finished text for your developer or Claude Code appears here." to="/runs" b="Open analyses" />)}</div>;
}

export function BriefPage({ id }: { id: string }) {
  const { api, say } = useApp(), run = useData(() => api.run(id), `run-${id}`).data; if (!run) return <div className="wrap"><p className="muted load">Loading</p></div>;
  const list = chosen(run), text = brief(run, list);
  const copy = async () => { try { await navigator.clipboard.writeText(text); say('Brief copied'); } catch { const s = getSelection(), p = document.getElementById('brief'); if (s && p) { s.selectAllChildren(p); say('The text is selected. Press Ctrl+C'); } } };
  return <div className="wrap"><header className="rh"><div><Link to={`/run/${id}`} className="back"><Icon n="left" />{run.title}</Link><h1>{run.kind === 'creative' ? 'Brief for your designer' : run.kind === 'path' ? 'Brief for the ad and the page' : 'Brief for your developer or Claude Code'}</h1><p className="meta muted">{adviceWord(list.length)} from the analysis</p></div><div className="acts"><button className="btn primary" onClick={() => void copy()} disabled={!list.length}><Icon n="copy" />Copy</button></div></header>
    {list.length ? <section className="card pad"><p className="muted gap">{run.kind === 'creative' ? 'Send this text to your designer or the person who edits your videos.' : run.kind === 'path' ? 'The ad and the page have separate sections, so you can give them to different people. Claude Code can do the page part in your site’s folder.' : 'Send this text to your developer, or paste it into Claude Code in your site’s folder.'}</p><pre id="brief" tabIndex={0}>{text}</pre></section> : <Empty t="The brief is empty" d="Go back to the analysis and choose suggestions." to={`/run/${id}`} b="Back to the analysis" />}</div>;
}

type F = [keyof Profile, string, string, string?];
const GROUPS: [string, string, F[]][] = [
  ['Product', 'We use these words to check headlines and suggest replacements.', [['name', 'Project name', 'For example, a store or a brand'], ['product', 'What you sell', 'Coffee beans by subscription'], ['offer', 'Main message', 'What it is and the benefit, in one line', 'We put it in the headline and show how it looks. Write it in your buyers’ language.']]],
  ['Market', 'We check the page language and currency. Choose a country and we fill in both.', [['country', 'Country', 'Start typing a name'], ['language', 'Buyers’ language', 'Choose a language'], ['currency', 'Currency', '$'], ['culture', 'Holidays and traditions', 'Christmas, Lent, gift season', 'We consider religion and traditions only for the market as a whole, never for individual people.']]],
  ['Buyers and price', 'We compare the price with income and check whether it is too high.', [['audience', 'Who buys', 'Work from home, drink 2–3 cups a day'], ['income', 'Monthly income', '5200'], ['price', 'Price', '24'], ['period', 'Price is per', 'per month']]]
];
export function Market() {
  const { api, say } = useApp(), q = useData(api.profile, 'profile'), [p, set] = useState<Profile | null>(null), [raw, setRaw] = useState<Record<string, string>>({}), [wait, setWait] = useState(false);
  useEffect(() => { if (q.data && !p) { set(q.data); setRaw({ price: q.data.price?.toString() ?? '', income: q.data.income?.toString() ?? '' }); } }, [q.data, p]);
  if (!p) return <div className="wrap narrow"><h1 className="page-title">Market & product</h1>{q.error && <p className="err">{q.error}</p>}</div>;
  const l = load(p), numeric = (k: keyof Profile): k is 'price' | 'income' => k === 'price' || k === 'income';
  const put = (k: keyof Profile, v: string) => { if (!numeric(k)) return set({ ...p, [k]: v }); const s = v.replace(/[^\d.,\s]/g, ''); setRaw({ ...raw, [k]: s }); const n = parseFloat(s.replace(/\s/g, '').replace(',', '.')); set({ ...p, [k]: n > 0 ? n : null }); };
  const place = placeOf(p.country), choose = (x: Place) => set({ ...p, country: x.name, language: x.langs[0], currency: x.currency });
  const pickers: Partial<Record<keyof Profile, (label: string, ph: string) => ReactNode>> = {
    country: (label, ph) => <Picker key="country" label={label} placeholder={ph} value={p.country} max={80} lead={place && <Flag of={place} />} find={findPlaces} onType={v => set({ ...p, country: v })} onPick={choose} row={x => ({ key: x.code, name: x.name, note: x.langs.join(', '), lead: <Flag of={x} /> })} />,
    language: (label, ph) => <Picker key="language" label={label} placeholder={ph} value={p.language} max={60} find={findLangs} onType={v => set({ ...p, language: v })} onPick={x => set({ ...p, language: x[0] })} row={x => ({ key: x[0], name: x[0], note: x[1] })}>
      {place && place.langs.length > 1 && <span className="langs" role="group" aria-label={`Languages of ${place.name}`}>{place.langs.map(l => <button key={l} type="button" aria-pressed={p.language === l} onClick={() => set({ ...p, language: l })}>{l}</button>)}</span>}</Picker>
  };
  const save = async (e: FormEvent) => { e.preventDefault(); if (api.showcase) return say('The demo does not save data'); setWait(true); try { await api.saveProfile(p); say('Saved. New analyses will use it'); } catch (x) { say(x instanceof Error ? x.message : 'Not saved'); } setWait(false); };
  return <form className="wrap narrow" onSubmit={save}><div className="ph"><h1 className="page-title">Market & product</h1><button className="btn primary" disabled={wait}>Save</button></div>
    {GROUPS.map(([t, d, fs]) => <section key={t} className="card pad form"><h2 className="h3">{t}</h2><p className="muted">{d}</p><div className="fields">{fs.map(([k, label, ph, hint]) => pickers[k]?.(label, ph) ?? <label key={k} className={hint || k === 'product' || k === 'audience' ? 'w' : ''}>{label}<input value={numeric(k) ? raw[k] ?? '' : p[k] as string} placeholder={ph} inputMode={numeric(k) ? 'decimal' : undefined} onChange={e => put(k, e.target.value)} />{hint && <small>{hint}</small>}</label>)}</div>
      {t.startsWith('Buyers') && l !== null && <p className="load-row"><b>{num(l, 1)}%</b> of monthly income goes to your product. {l >= 10 ? 'That is a lot: we will check for installments or a smaller package.' : 'That is a small amount: no need to hide the price.'}</p>}</section>)}<DropProduct /></form>;
}

/** Согласие на дообучение даёт и отзывает только хозяин кабинета. По умолчанию выключено. */
export function Privacy() {
  const { api, say } = useApp(), q = useData(api.consent, 'consent'), [wait, setWait] = useState(false), d = q.data, who = useData(api.account, 'account').data;
  const erase = async () => { if (!confirm('Delete your account with all analyses? This cannot be undone. If you have a paid plan, it stops right away.')) return; setWait(true); try { await api.removeAccount(); location.assign('/'); } catch (e) { say(e instanceof Error ? e.message : 'Not deleted'); setWait(false); } };
  const flip = async () => { if (!d) return; if (d.allowed && !confirm('Withdraw your consent? All examples from your analyses are excluded from training right away.')) return; setWait(true); try { const r = await api.saveConsent(!d.allowed); q.set(() => r); say(r.allowed ? 'Consent given' : 'Consent withdrawn'); } catch (e) { say(e instanceof Error ? e.message : 'Not saved'); } setWait(false); };
  return <div className="wrap narrow"><h1 className="page-title">Data & privacy</h1>{q.error && <p className="err gap">{q.error}</p>}{d && <><section className="card pad gap"><div className="ph"><h2 className="h3" id="agree">Use my analyses to improve the product</h2><button className="switch" role="switch" aria-checked={d.allowed} aria-labelledby="agree" disabled={wait} onClick={() => void flip()}><i /></button></div>
    <p>If you turn this on, suggestions reviewed by our experts become training examples and the platform makes fewer mistakes. This covers all products in your account and past analyses.</p><ul className="notes plain"><li>An example contains the site address, the text and size of page elements, the country, the product and the experts’ rating.</li><li>We automatically hide emails and phone numbers found in page text.</li><li>The analysis works the same with or without your consent.</li><li>You can withdraw at any time. The examples are excluded right away and the versions that learned from them are flagged.</li></ul></section>
    <section className="card pad"><h2 className="h3">What we store</h2><p className="muted">{who?.hosted ? 'Screenshots, analyses and screen data are stored on our server. Other customers can’t see them, and our team sees the content only with your consent above.' : 'Screenshots, analyses and screen data are stored in the data folder on your computer or in your database.'} Deleting an analysis deletes everything that belongs to it, including examples.{who?.hosted && ' If you buy a plan, you enter your card on Stripe’s page. We never see it and store only your plan and its dates. If one of our ChatGPT ads brought you here, we tell OpenAI that a sign-up or a plan purchase happened and which plan it was, without your email or analyses. In Europe we do it only if you agreed. If you send us feedback, our team sees it with your email. It is deleted with your account.'} When Claude takes part, the page screenshot and text are sent to Claude by Anthropic, directly or through our provider Runware, together with your explanation and your earlier decisions on suggestions for this product. For an ad, we send the pictures or video frames and the text next to them. The video file itself never leaves your device. If analytics is connected, total numbers for the page go there too, without data about individual people. The analytics key is stored encrypted. If you connect Claude on the Claude page, it can read the analyses, suggestions and product details of this account until you disconnect it. Your browser turns voice into text: Chrome, Edge and Safari may send the recording to their servers. We receive only the text.</p></section>{who?.email && <section className="card pad" style={{ marginTop: 17 }}><h2 className="h3">Delete account</h2><p className="muted" style={{ margin: '6px 0 14px' }}>We delete the login {who.email}, all analyses and screenshots.</p><button className="btn" disabled={wait} onClick={() => void erase()}><Icon n="trash" />Delete account</button></section>}</>}</div>;
}
