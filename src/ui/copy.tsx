import type { AdCopy, Copies, CreativeInput } from '../engine/types';
import { COPY } from '../engine/spots';
import { useApp } from './ctx';
import { Icon } from './icons';

const size = (now: number, max: number) => <small className={`len${now > max ? ' over' : ''}`}>{now} of {max} characters{now > max && ', the rest is hidden under “See more”'}</small>;
function One({ x, input, best }: { x: AdCopy; input: CreativeInput; best?: boolean }) {
  const { say } = useApp(), max = COPY[input.spot];
  const copy = async () => { try { await navigator.clipboard.writeText([x.headline, x.text].filter(Boolean).join('\n\n')); say('Text copied'); } catch { say('Your browser did not allow copying. Select the text and copy it'); } };
  return <section className={`card pad txt${best ? ' best' : ''}`}><div className="th2"><small>{x.angle}</small><button type="button" className="btn" onClick={() => void copy()}><Icon n="copy" />Copy</button></div>
    <p className="body">{x.text}</p>{size(x.text.length, max.text)}
    <div className="cta">{x.headline ? <span><b>{x.headline}</b>{size(x.headline.length, max.headline)}</span> : <span />}<span className="pill">{x.button}</span></div>
    {x.why && <p className="muted">{x.why}</p>}</section>;
}
/** Текст рядом с рекламой: что не так с нынешним, исправленный вариант и другие заходы. */
export function AdText({ copy: c, input, link }: { copy?: Copies; input: CreativeInput; link?: boolean }) {
  if (!c || !c.better && !c.options.length) return null; const now = input.text.trim();
  return <><div className="lh"><h2>Text next to the ad</h2><span className="muted">{link ? 'Leads to this exact page' : now ? 'Your text, rewritten, and other ideas' : 'Ready to use with this picture'}</span></div>
    <div className={`now-better${now && c.better ? '' : ' solo'}`}>{now && <section className="card pad txt was"><div className="th2"><small>Your text now</small></div><p className="body">{now}</p>{size(now.length, COPY[input.spot].text)}{c.issues.length > 0 && <ul className="iss">{c.issues.map(i => <li key={i}><Icon n="x" />{i}</li>)}</ul>}</section>}{c.better && <One x={c.better} input={input} best />}</div>
    {c.options.length > 0 && <div className="vars">{c.options.map(o => <One key={o.angle + o.text} x={o} input={input} />)}</div>}</>;
}
