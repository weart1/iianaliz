import { useEffect, useMemo, useRef, useState } from 'react';
import type { Finding, Run, Screen, Shot, Status } from '../engine/types';
import { FEW, drops, gain, worstStep } from '../engine/funnel';
import { num, plural } from '../engine/words';
import { CERT, KIND, LEVEL, Link, adviceWord, useApp, useData, when } from './ctx';
import { TrafficCard } from './cabinet';
import { Icon } from './icons';

type Decide = (f: Finding, s: Status, reason?: string) => void;
const REASONS = ['Ошибка анализа', 'Не в нашем стиле', 'Уже исправлено'];

export function Report({ id }: { id: string }) {
  const { api, go, say } = useApp(), q = useData(() => api.run(id), `run-${id}`, r => r.state === 'queued' || r.state === 'running' ? 900 : false), run = q.data;
  if (q.error && !run) return <div className="wrap"><h1 className="page-title">Анализ не открылся</h1><p className="muted gap">{q.error}</p><Link to="/runs" className="btn">Все анализы</Link></div>;
  if (!run) return <div className="wrap"><p className="muted load">Загружаем</p></div>;
  const act = async (fn: () => Promise<unknown>, after: () => void) => { try { await fn(); after(); } catch (e) { say(e instanceof Error ? e.message : 'Не получилось'); } };
  const decide: Decide = (f, status, reason) => {
    const was = f.status, put = (s: Status) => q.set(r => ({ ...r, result: r.result && { ...r.result, findings: r.result.findings.map(x => x.id === f.id ? { ...x, status: s } : x) } }));
    put(status); void api.decide(id, f.id, status, reason ?? null).catch(e => { put(was); say(e instanceof Error ? e.message : 'Решение не сохранилось'); });
  };
  const taken = run.result?.findings.filter(f => f.status === 'accepted' || f.status === 'done').length ?? 0;
  return <div className="wrap rep">
    <header className="rh"><div><Link to={`/runs/${run.kind}`} className="back"><Icon n="left" />Анализы</Link><h1>{run.title}</h1>
      <p className="meta"><span className="pill">{KIND[run.kind]}</span><span className="pill">{run.device === 'phone' ? 'Телефон' : 'Компьютер'}</span>{run.demo && <span className="pill blue">Учебный пример, данные выдуманы</span>}<span className="muted">{when(run.createdAt)}</span></p></div>
      <div className="acts">{!api.showcase && (run.state === 'done' || run.state === 'failed') && <><button className="btn" onClick={() => void act(async () => { const r = await api.retry(id); if (r.id !== id) go(`/run/${r.id}`); }, q.reload)}><Icon n="history" />Повторить</button><button className="btn icon" aria-label="Удалить анализ" onClick={() => { if (confirm('Удалить анализ и его снимки?')) void act(() => api.remove(id), () => go('/runs')); }}><Icon n="trash" /></button></>}
        {run.state === 'done' && (taken ? <Link to={`/brief/${id}`} className="btn primary"><Icon n="file" />Задание: {taken}</Link> : <button className="btn primary" disabled title="Сначала возьмите советы в задание"><Icon n="file" />Задание пусто</button>)}</div></header>
    {run.state === 'failed' && <section className="card pad fail"><h2>Разбор не получился</h2><p>{run.error}</p></section>}
    {(run.state === 'queued' || run.state === 'running') && <section className="card pad work" aria-live="polite"><h2>{run.stage || 'Идёт разбор'}</h2><p className="muted">Обычно это занимает меньше минуты. Страницу можно закрыть, разбор продолжится.</p><div className="track"><span /></div></section>}
    {run.state === 'done' && run.result && <Body run={run} decide={decide} />}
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
    {r.findings.length > 0 && <div className="lead"><section className="card pad"><h2>Начните с этого</h2><ol className="first">{top.map(f => <li key={f.id}><button onClick={() => jump(f)}><span className="pin">{f.n}</span><span><b>{f.title}</b><small>{f.replace}</small></span><Icon n="right" /></button></li>)}</ol></section>
      <section className="card pad"><h2>Проверки</h2><p className="score"><b>{ok}</b> из {r.checks.length} пройдено</p><div className="meter" aria-hidden="true"><span style={{ width: `${ok / Math.max(1, r.checks.length) * 100}%` }} /></div><p className="muted">Это доля пройденных правил, а не вероятность продажи. Рост продаж покажет только тест на ваших посетителях.</p>
        <details><summary>Показать все проверки</summary><ul className="checks">{[...r.checks].sort((a, b) => +a.ok - +b.ok).map((c, i) => <li key={i} className={c.ok ? 'ok' : 'no'}><Icon n={c.ok ? 'check' : 'x'} />{c.name}<span className="sr">{c.ok ? ': пройдена' : ': не пройдена'}</span></li>)}</ul></details></section></div>}
    <TrafficCard run={run} />
    {run.kind === 'funnel' && <Funnel run={run} pick={setScreen} screen={screen} />}
    {run.kind === 'quiz' && <Strip run={run} pick={setScreen} screen={screen} />}
    {run.profile.about && <details className="card pad about"><summary>Как всё устроено, со слов компании</summary><p>{run.profile.about}</p>{r.ai !== 'ok' && !api.showcase && <small>В этот раз Claude не участвовал, поэтому объяснение попало только в задание, а на советы не повлияло.</small>}</details>}
    {(r.notes.length > 0 || r.ai !== 'ok') && <ul className="notes">{r.notes.map(n => <li key={n}>{n}</li>)}{r.ai === 'off' && !api.showcase && <li>Проверены измеримые правила. Чтобы Claude разобрал ещё и сами тексты, добавьте ключ API, как описано в README.</li>}{r.ai === 'failed' && <li>Claude не ответил, поэтому здесь только проверки по правилам. Нажмите «Повторить», чтобы попробовать ещё раз.</li>}</ul>}
    {!r.findings.length ? <section className="card pad"><h2>Слабых мест не нашли</h2><p className="muted">Все проверки пройдены. Дальше помогут только данные: тест или запись поведения посетителей.</p></section>
      : <><div className="lh"><h2>{screen === null ? 'Что исправить' : r.screens[screen].title}</h2><span className="muted">{adviceWord(shown.length)}</span>{screen !== null && <button className="btn" onClick={() => setScreen(null)}>Показать все</button>}</div>
        <div className="split"><PageMap run={run} page={page} active={active} pick={jump} />
          <div className="list" ref={list}>{shown.map(f => <Card key={f.id} run={run} f={f} decide={decide} zoom={() => setZoom(f)} many={run.kind !== 'landing'} />)}{!shown.length && <p className="card pad muted">На этом экране слабых мест не нашли.</p>}</div></div></>}
    {zoom && <Zoom run={run} f={zoom} close={() => setZoom(null)} />}
  </>;
}

/** Снимок страницы целиком. Номера совпадают с карточками справа. */
function PageMap({ run, page, active, pick }: { run: Run; page: Screen; active: string; pick: (f: Finding) => void }) {
  const { api } = useApp(), box = useRef<HTMLDivElement>(null), mine = run.result!.findings.filter(f => f.screen === page.n), cur = mine.find(f => f.id === active);
  useEffect(() => { const b = box.current; if (b && cur && page.w) b.scrollTo({ top: Math.max(0, cur.box.y * b.clientWidth / page.w - 90), behavior: 'smooth' }); }, [cur, page]);
  const spots: { f: Finding; x: number; y: number }[] = [];
  for (const f of [...mine].sort((a, b) => a.box.y - b.box.y)) { const y = Math.min(f.box.y, page.h - 20) / page.h * 100; let x = 0; while (spots.some(s => s.x === x && Math.abs(s.y - y) * page.h / 100 < 34 * page.w / 300)) x++; spots.push({ f, x, y }); }
  return <aside className="map card"><div className="mh"><b>{page.title}</b><span className="muted">{adviceWord(mine.length)}</span></div>
    {page.file ? <div className="mv" ref={box} tabIndex={0} aria-label={`Снимок: ${page.title}`}><div className="mi"><img src={api.file(run.id, page.file)} width={page.w} height={page.h} alt={`Снимок экрана «${page.title}»`} />
      {cur && <i className="hl" style={{ left: `${cur.box.x / page.w * 100}%`, top: `${cur.box.y / page.h * 100}%`, width: `${cur.box.w / page.w * 100}%`, height: `${Math.min(cur.box.h, page.h - cur.box.y) / page.h * 100}%` }} />}
      {spots.map(({ f, x, y }) => <button key={f.id} className={`pin${f.id === active ? ' on' : ''}`} style={{ left: 8 + x * 30, top: `calc(${y}% + 6px)` }} aria-label={`Совет ${f.n}: ${f.title}`} onClick={() => pick(f)}>{f.n}</button>)}</div></div>
      : <p className="muted pad">Для этого шага не указана ссылка, поэтому снимка нет.</p>}</aside>;
}

export function Pic({ run, shot, kind, label, open }: { run: { id: string }; shot: Shot; kind: 'bad' | 'good'; label: string; open?: () => void }) {
  const { api } = useApp(), p = (v: number, all: number) => `${v / all * 100}%`;
  const img = <span className="sh"><img src={api.file(run.id, shot.file)} width={shot.w} height={shot.h} alt={label} loading="lazy" />{shot.marks.map((m, i) => <i key={i} className={shot.gap ? 'gapline' : 'mark-box'} style={{ left: p(m.x, shot.w), top: p(m.y, shot.h), width: p(m.w, shot.w), height: shot.gap ? 0 : p(m.h, shot.h) }}>{shot.gap && <em>здесь пусто</em>}</i>)}</span>;
  return open ? <button className={`pb ${kind}`} onClick={open} aria-label={`${label}. Увеличить`}>{img}</button> : <div className={`pb ${kind}`}>{img}</div>;
}
const goodLabel = (f: Finding) => f.skipTo !== undefined ? 'Сразу следующий экран' : f.after && !f.after.marks.length ? 'Лишнее убрано' : '';

export function Pair({ run, f, open }: { run: { id: string }; f: Finding; open?: () => void }) {
  return <div className={`pair${f.before.w > 500 ? ' wide' : ''}`}>
    <figure className="bad"><figcaption><Icon n="x" />Сейчас</figcaption><Pic run={run} shot={f.before} kind="bad" label={`Сейчас: ${f.title}`} open={open} /></figure>
    <figure className="good"><figcaption><Icon n="check" />Как лучше{goodLabel(f) && <span>{goodLabel(f)}</span>}</figcaption>{f.after ? <Pic run={run} shot={f.after} kind="good" label={`Как лучше: ${f.replace}`} open={open} /> : <div className="noshot"><p><b>Нужны ваши данные</b>Готовый вид не рисуем, чтобы ничего не выдумать. Что сделать, написано ниже.</p></div>}</figure></div>;
}

function Card({ run, f, decide, zoom, many }: { run: Run; f: Finding; decide: Decide; zoom: () => void; many: boolean }) {
  const [asked, setAsked] = useState(false), cert = CERT[f.certainty], page = run.result!.screens[f.screen];
  if (f.status === 'dismissed') return <article id={`f-${f.id}`} className="card off"><span className="pin">{f.n}</span><span><b>{f.title}</b>{asked ? <small className="why-not">Почему? {REASONS.map(r => <button key={r} className="btn" onClick={() => { decide(f, 'dismissed', r); setAsked(false); }}>{r}</button>)}</small> : <small>Отмечено как неподходящее</small>}</span><button className="btn" onClick={() => decide(f, 'new')}>Вернуть</button></article>;
  const taken = f.status === 'accepted' || f.status === 'done';
  return <article id={`f-${f.id}`} className={`card adv${taken ? ' taken' : ''}`}>
    <header><span className="pin">{f.n}</span><div><h3>{f.title}</h3><p className="meta"><span className={`lv ${f.level}`}>{LEVEL[f.level]}</span><span className="pill" title={cert[1]}>{cert[0]}</span>{f.by === 'ai' && <span className="pill blue">Claude</span>}<span className="muted">{[many && page.title, f.where !== page.title && f.where].filter(Boolean).join(', ')}</span></p></div></header>
    <Pair run={run} f={f} open={zoom} />
    <dl className="fix"><div className="rm"><dt><Icon n="minus" />Убрать</dt><dd>{f.remove}</dd></div><div className="add"><dt><Icon n="plus" />Заменить на</dt><dd>{f.replace}</dd></div><div className="why"><dt><Icon n="bulb" />Почему</dt><dd>{f.why}</dd></div></dl>
    {f.facts?.map(x => <p key={x.text} className="fact"><Icon n="globe" /><span>{x.text} <a href={x.source.url} target="_blank" rel="noreferrer">{x.source.name}</a></span></p>)}
    <p className="ev">{f.evidence.map(([k, v]) => <span key={k}>{k}: <b>{v}</b></span>)}{f.factor && <span className="fac">{f.factor}</span>}</p>
    <footer><span className="src muted">{f.source ? <>Источник: <a href={f.source.url} target="_blank" rel="noreferrer">{f.source.name}</a></> : f.certainty === 'fact' ? 'Измерено на вашей странице' : 'Опыт практиков. Проверьте тестом'}</span>
      <button className="btn" onClick={() => { setAsked(true); decide(f, 'dismissed'); }}>Не подходит</button>
      {taken ? <button className="btn on" onClick={() => decide(f, 'new')} title="Убрать из задания"><Icon n="check" />В задании</button> : <button className="btn primary" onClick={() => decide(f, 'accepted')}><Icon n="plus" />Взять в задание</button>}</footer></article>;
}

export function Zoom({ run, f, close }: { run: { id: string }; f: Finding; close: () => void }) {
  const d = useRef<HTMLDialogElement>(null); useEffect(() => { d.current?.showModal(); }, []);
  return <dialog className="zoom" ref={d} onClose={close} onClick={e => { if (e.target === d.current) d.current?.close(); }} aria-label={f.title}><header><h2>{f.title}</h2><button className="btn icon" onClick={() => d.current?.close()} aria-label="Закрыть"><Icon n="x" /></button></header><Pair run={run} f={f} /></dialog>;
}

function Strip({ run, pick, screen }: { run: Run; pick: (n: number | null) => void; screen: number | null }) {
  const { api } = useApp(), r = run.result!;
  return <section className="card pad"><h2>Путь по квизу</h2><p className="muted">Нажмите на экран, чтобы увидеть советы только по нему.</p><div className="strip" role="group" aria-label="Экраны квиза">{r.screens.map(s => { const n = r.findings.filter(f => f.screen === s.n && f.status !== 'dismissed').length; return <button key={s.n} aria-pressed={screen === s.n} className={n ? 'has' : ''} onClick={() => pick(screen === s.n ? null : s.n)}><span className="th"><img src={api.file(run.id, s.file)} alt="" loading="lazy" />{n > 0 && <i className="pin">{n}</i>}</span><b>{s.title}</b><small>{n ? adviceWord(n) : 'всё хорошо'}</small></button>; })}</div></section>;
}

/** Карта воронки: сколько людей на каждом шаге, где потеряли больше всего и что это значит в заказах. */
function Funnel({ run, pick, screen }: { run: Run; pick: (n: number | null) => void; screen: number | null }) {
  const { api } = useApp(), r = run.result!, v = r.screens.map(s => s.visits), d = drops(v), w = worstStep(v), max = Math.max(...v.map(x => x ?? 0), 1), first = v[0], last = v.at(-1);
  const plus = w ? gain(v, w.at) : null, price = run.profile.price, few = w && (v[w.at + 1] ?? 0) < FEW;
  return <section className="card pad fun"><h2>{w ? `Слабое место: переход «${r.screens[w.at].title}» → «${r.screens[w.at + 1].title}»` : 'Карта воронки'}</h2>
    <p className="muted">{w ? `Здесь останавливаются ${num(w.share * 100)} из каждых 100 человек, на других шагах меньше. Поэтому советы по шагу «${r.screens[w.at].title}» стоят выше остальных.` : 'Добавьте число посетителей на каждом шаге, и мы покажем, где потери больше всего.'}</p>
    <ol className="fsteps">{r.screens.map((s, i) => { const n = r.findings.filter(f => f.screen === i && f.status !== 'dismissed').length, x = d[i], bad = w?.at === i; return <li key={i}>
      <button className="fs" aria-pressed={screen === i} onClick={() => pick(screen === i ? null : i)} title={s.visits !== null && first ? `${s.title}: ${num(s.visits)}, это ${num(s.visits / first * 100, 1)}% от первого шага` : s.title}><span className="ft">{s.file ? <img src={api.file(run.id, s.file)} alt="" loading="lazy" /> : <Icon n="check" />}</span><span className="fn"><b>{s.title}</b><small>{s.file ? n ? adviceWord(n) : 'всё хорошо' : 'без снимка'}</small></span><span className="fb"><i style={{ width: `${(s.visits ?? 0) / max * 100}%` }} /><em>{s.visits === null ? 'нет данных' : num(s.visits)}</em></span></button>
      {i < r.screens.length - 1 && <p className={`loss${bad ? ' worst' : ''}`}>{x ? <>{bad && <Icon n="alert" />}Ушли {plural(x.lost, 'человек', 'человека', 'человек')}, это {num(x.rate * 100)}%{bad && <b>Самая большая доля потерь</b>}</> : 'Потерю не посчитать: нет чисел или их стало больше'}</p>}</li>; })}</ol>
    {w && plus !== null && plus >= .5 && last != null && <div className="what"><div><small>Если удержать 10 из каждых 100 ушедших на этом шаге</small><b>+{plural(Math.round(plus), 'заказ', 'заказа', 'заказов')} в месяц</b></div>{price && <div><small>В деньгах по цене {[num(price, 2), run.profile.currency].join(' ')}</small><b>+{[num(Math.round(plus) * price), run.profile.currency].join(' ')}</b></div>}<p className="muted">Это расчёт, а не обещание: считаем, что следующие шаги останутся такими же.{few ? ' Людей на следующем шаге меньше 100, поэтому цифра очень приблизительная.' : ''}</p></div>}
  </section>;
}
