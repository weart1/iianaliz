import { useEffect, useRef, useState } from 'react';
import { useApp } from './ctx';

/** Окно с просьбой об отзыве. Можно ли спросить, решает сервер, здесь выбираем спокойный момент. */
export function Feedback() {
  const { api, path } = useApp(), [open, setOpen] = useState(false), [done, setDone] = useState(false), [tick, bump] = useState(0);
  // Анализ закончился, пока человек ждал на той же странице.
  useEffect(() => { const f = () => bump(n => n + 1); addEventListener('run-done', f); return () => removeEventListener('run-done', f); }, []);
  useEffect(() => {
    if (done || open || path.startsWith('/new')) return; let on = true, t: ReturnType<typeof setTimeout>;
    // Сначала даём посмотреть отчёт. Не перебиваем, когда человек пишет или открыл другое окно.
    const show = () => { if (!on) return; if (document.querySelector('dialog[open]') || document.activeElement?.matches('input,textarea,select')) t = setTimeout(show, 5000); else setOpen(true); };
    api.feedback().then(r => { if (on && r.ask) t = setTimeout(show, path.startsWith('/run/') ? 15_000 : 1500); }, () => {});
    return () => { on = false; clearTimeout(t); };
  }, [api, path, tick, done, open]);
  return open ? <Ask close={() => { setOpen(false); setDone(true); }} /> : null;
}
function Ask({ close }: { close: () => void }) {
  const { api, say } = useApp(), [busy, setBusy] = useState(false), [err, setErr] = useState(''), d = useRef<HTMLDialogElement>(null), sent = useRef(false), [want, setWant] = useState(''), [improve, setImprove] = useState('');
  useEffect(() => { d.current?.showModal(); }, []);
  // Ошибку показываем в самом окне: обычное сообщение осталось бы под ним.
  const send = async () => { setBusy(true); setErr(''); try { await api.sendFeedback(want.trim(), improve.trim()); sent.current = true; say('Thank you! We read every reply'); d.current?.close(); } catch (e) { setErr(e instanceof Error ? e.message : 'It was not sent. Please try again'); setBusy(false); } };
  return <dialog className="fbk" ref={d} aria-labelledby="ask-h" onClose={() => { if (!sent.current) void api.skipFeedback().catch(() => {}); close(); }}>
    <form onSubmit={e => { e.preventDefault(); void send(); }}>
      <h2 id="ask-h">Help us improve Upvertly</h2><p className="muted">You have run a couple of analyses, so your opinion matters. Answer one question or both.</p>
      <label><span>What would you like to see here?</span><textarea rows={3} maxLength={2000} value={want} onChange={e => setWant(e.target.value)} placeholder="A feature, a report, an integration" /></label>
      <label><span>What should we do better?</span><textarea rows={3} maxLength={2000} value={improve} onChange={e => setImprove(e.target.value)} placeholder="Something confusing, wrong or missing" /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="fbk-row"><button type="button" className="btn" onClick={() => d.current?.close()}>Not now</button><button className="btn primary" disabled={busy || !(want.trim() || improve.trim())}>{busy ? 'Sending' : 'Send feedback'}</button></div>
    </form></dialog>;
}
