import { useState } from 'react';
import { useAct, useApp, useData, when } from './ctx';
import { Icon } from './icons';

const ASK = ['Analyze my landing page and fix it in this project', 'Which suggestions in my last analysis matter most, and why?', 'Who will this ad attract? Here is the link to the picture', 'Does this ad match the page it leads to? Here are both links', 'Fill in my product and market from this code, and show me before you save'];
/** Подключение Claude. Показываем только то, что нужно сделать, по одному шагу. */
export function ClaudePage() {
  const { api, say } = useApp(), q = useData(api.links, 'links', () => document.hidden ? 15_000 : 5_000), { busy, run } = useAct(), [way, setWay] = useState<'code' | 'app'>('code'), d = q.data;
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); say('Copied'); } catch { say('Select the text and press Ctrl+C'); } };
  const line = (t: string) => <div className="cmd"><code tabIndex={0}>{t}</code><button type="button" className="btn" onClick={() => void copy(t)}><Icon n="copy" />Copy</button></div>;
  return <div className="wrap narrow"><h1 className="page-title">Claude</h1>{q.error && <p className="err gap">{q.error}</p>}
    <p className="muted lead-text">Connect Claude and it can run analyses, open your results and make the changes in your code.</p>
    {d && <>{d.items.length > 0 && <section className="card pad gap"><h2 className="h3">Connected</h2><ul className="links">{d.items.map(x => <li key={x.id}><span><b>{x.app}</b><small>{x.last ? `Last used ${when(x.last)}` : `Connected ${when(x.at)}`}</small></span><button className="btn" disabled={!!busy} onClick={() => { if (confirm(`Disconnect ${x.app}? It loses access right away.`)) void run('unlink', async () => { await api.unlink(x.id); q.set(s => ({ ...s, items: s.items.filter(i => i.id !== x.id) })); }, 'Disconnected'); }}>Disconnect</button></li>)}</ul></section>}
      <section className="card pad gap"><div className="seg" role="group" aria-label="Where you use Claude"><button aria-pressed={way === 'code'} onClick={() => setWay('code')}>Claude Code</button><button aria-pressed={way === 'app'} onClick={() => setWay('app')}>Claude app</button></div>
        {way === 'code' ? <ol className="how steps"><li>Run this command in your terminal:{line(`claude mcp add --transport http --scope user upvertly ${d.url}`)}</li>{d.hosted && <li>Sign in. Your browser opens and asks for permission:{line('claude mcp login upvertly')}</li>}<li>Open Claude Code in your site’s folder and ask in your own words.</li></ol>
          : d.hosted ? <ol className="how steps"><li>In Claude, open <a className="text" href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">Connectors</a>, click Add, then Add custom connector. On a Team or Enterprise plan an owner adds it in the organization settings.</li><li>Paste this address and click Continue:{line(d.url)}</li><li>Click Connect and allow access. Then start a new chat.</li></ol>
            : <p className="gap-top">The Claude app can’t reach a server on your computer. Use Claude Code here, or connect the app to the public address of your platform.</p>}</section></>}
    <section className="card pad gap"><h2 className="h3">What you can ask</h2><ul className="asks">{ASK.map(t => <li key={t}>{t}</li>)}</ul></section>
    <section className="card pad"><h2 className="h3">Good to know</h2><ul className="notes plain"><li>Each page or ad that Claude analyzes uses one page of your plan, the same as on the site.</li><li>Claude sees all products in your account. It can’t delete analyses, change your plan or close your account.</li><li>The results you ask for are sent to Claude and appear in your chat.</li><li>Ads from your computer and videos are uploaded here on the site. By link, Claude can send pictures.</li></ul></section></div>;
}
