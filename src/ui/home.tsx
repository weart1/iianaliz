import { useEffect, useState, type FormEvent } from 'react';
import type { Device, Kind, Run, StepInput } from '../engine/types';
import { SERVICES } from '../engine/traffic';
import { KIND, Link, adviceWord, useApp, useData, when } from './ctx';
import { Icon } from './icons';
import { Flag } from './picker';
import { placeOf } from './places';
import { Voice } from './voice';

const ABOUT: Record<Kind, [string, string]> = {
  landing: ['Объясните суть страницы', 'Откуда приходят люди, что они должны сделать и что будет дальше. Например: реклама ведёт сюда, человек оставляет заявку, менеджер звонит и продаёт курс.'],
  quiz: ['Объясните суть квиза', 'Кто его проходит, зачем нужны вопросы и что человек получает в конце. Например: подбираем уход за кожей, по ответам менеджер собирает набор.'],
  funnel: ['Объясните суть воронки', 'Откуда приходят люди, зачем нужен каждый шаг, где вы зарабатываете и что сделано намеренно. Например: на первом шаге продаём пробный набор почти без прибыли, зарабатываем на подписке.']
};
const blank = (title = ''): StepInput => ({ title, url: '', visits: null });
const START: Record<Kind, () => StepInput[]> = { landing: () => [blank()], quiz: () => [blank()], funnel: () => [blank('Лендинг'), blank('Товар'), blank('Оформление'), blank('Заказ')] };
const HINT: Record<Kind, string> = {
  landing: 'Снимем страницу целиком, найдём слабые блоки и покажем, как их исправить.',
  quiz: 'Пройдём вопросы сами, как обычный посетитель. Контакты не заполняем и формы не отправляем.',
  funnel: 'Добавьте страницы по порядку и сколько людей доходит до каждой. Найдём, где вы теряете больше всего.'
};

export function NewRun({ kind: first = 'landing' }: { kind?: Kind }) {
  const { api, go, say } = useApp(), [kind, setKind] = useState<Kind>(first), [device, setDevice] = useState<Device>('phone'), [steps, setSteps] = useState(START[first]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [about, setAbout] = useState('');
  const profile = useData(api.profile, 'profile').data, place = placeOf(profile?.country ?? '');
  const source = useData(async () => ({ now: await api.analytics() }), 'analytics').data?.now, own = steps.some(s => s.visits !== null), ph = source && !own ? 'возьмём сами' : 'число';
  // Ссылка из списка страниц аналитики.
  useEffect(() => { const u = new URLSearchParams(location.search).get('url'); if (u) setSteps(s => s.map((x, i) => i ? x : { ...x, url: u })); }, []);
  const pick = (k: Kind) => { setKind(k); setError(''); setSteps(s => { const n = START[k](); n[0].url = s[0].url; return n; }); };
  const edit = (i: number, p: Partial<StepInput>) => setSteps(s => s.map((x, j) => j === i ? { ...x, ...p } : x));
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (api.showcase) return say('В витрине открыты готовые примеры. Свои страницы разбирает установленная платформа');
    if (!steps.some(s => s.url.trim())) return setError('Вставьте ссылку на страницу');
    setBusy(true); setError('');
    try { const { id } = await api.create({ kind, device, title: '', about, steps: kind === 'funnel' ? steps.filter(s => s.url.trim() || s.visits !== null) : steps }); go(`/run/${id}`); }
    catch (x) { setError(x instanceof Error ? x.message : 'Не получилось запустить разбор'); setBusy(false); }
  };
  return <form className="card new" onSubmit={submit}>
    <div className="seg" role="group" aria-label="Что разбираем">{(Object.keys(KIND) as Kind[]).map(k => <button key={k} type="button" aria-pressed={kind === k} onClick={() => pick(k)}>{KIND[k]}</button>)}</div>
    <p className="muted hint">{HINT[kind]}</p>
    {kind !== 'funnel'
      ? <input className="url" inputMode="url" autoComplete="url" aria-label="Ссылка на страницу" placeholder="Вставьте ссылку на страницу" value={steps[0].url} onChange={e => edit(0, { url: e.target.value })} />
      : <div className="steps"><div className="sh" aria-hidden="true"><span /><span>Шаг</span><span>Ссылка</span><span>Посетителей в месяц</span><span /></div>
        {steps.map((s, i) => <div key={i} className="st"><b>{i + 1}</b>
          <input aria-label={`Название шага ${i + 1}`} value={s.title} maxLength={80} onChange={e => edit(i, { title: e.target.value })} />
          <input aria-label={`Ссылка шага ${i + 1}`} inputMode="url" placeholder={i === steps.length - 1 ? 'можно не указывать' : 'https://'} value={s.url} onChange={e => edit(i, { url: e.target.value })} />
          <input aria-label={`Посетителей на шаге ${i + 1}`} inputMode="numeric" placeholder={ph} value={s.visits ?? ''} onChange={e => { const d = e.target.value.replace(/\D/g, '').slice(0, 9); edit(i, { visits: d ? +d : null }); }} />
          <button type="button" className="btn icon" aria-label={`Удалить шаг ${i + 1}`} disabled={steps.length < 3} onClick={() => setSteps(x => x.filter((_, j) => j !== i))}><Icon n="x" /></button></div>)}
        {steps.length < 8 && <button type="button" className="btn white" onClick={() => setSteps(s => [...s, blank(`Шаг ${s.length + 1}`)])}><Icon n="plus" />Добавить шаг</button>}</div>}
    {kind === 'funnel' && <p className="muted hint src-line">{source ? own ? 'Вы вписали свои числа, поэтому аналитику для потерь не используем.' : `Если оставить числа пустыми, возьмём посетителей за 30 дней из ${SERVICES[source.service]}. Для шага без ссылки чисел не будет.` : <>Числа можно не вводить вручную: <Link to="/analytics" className="text">подключите аналитику</Link>.</>}</p>}
    <Voice label={ABOUT[kind][0]} hint={ABOUT[kind][1]} value={about} onChange={setAbout} />
    {error && <p className="err" role="alert">{error}</p>}
    <div className="row">
      <div className="seg small" role="group" aria-label="Устройство"><button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')}><Icon n="phone" />Телефон</button><button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}><Icon n="screen" />Компьютер</button></div>
      <Link to="/market" className="mk">{place && profile?.product ? <Flag of={place} /> : <Icon n="globe" />}{profile?.product ? [profile.country, profile.product].filter(Boolean).join(', ') : 'Заполните рынок и товар'}</Link>
      <button className="btn primary" disabled={busy}>{busy ? 'Запускаем' : 'Разобрать'}<Icon n="arrow" /></button>
    </div>
  </form>;
}

const EX: [Kind, string, string][] = [['landing', 'Разбор лендинга', 'Непонятный заголовок, спрятанная кнопка, длинная форма.'], ['quiz', 'Разбор квиза', 'Лишние вопросы и контакты до результата.'], ['funnel', 'Разбор воронки', 'Где уходят люди и сколько заказов можно вернуть.']];

export function Home() {
  const { api, go, say } = useApp(), runs = useData(api.runs, 'runs', r => r.some(x => x.state === 'queued' || x.state === 'running') ? 2000 : false), [busy, setBusy] = useState<Kind | null>(null);
  const demoOf = (k: Kind) => runs.data?.find(r => r.demo && r.kind === k && r.state !== 'failed');
  const open = async (k: Kind) => { const d = demoOf(k); if (d) return go(`/run/${d.id}`); setBusy(k); try { go(`/run/${(await api.create({ demo: k })).id}`); } catch (e) { say(e instanceof Error ? e.message : 'Не получилось открыть пример'); setBusy(null); } };
  const own = runs.data?.filter(r => !r.demo).slice(0, 5) ?? [];
  return <div className="wrap home"><h1 className="hello">Что разберём?</h1><NewRun />
    <h2 className="h3 eh">Посмотрите на готовых примерах</h2>
    <div className="cards3">{EX.map(([k, t, d]) => <button key={k} className="card" onClick={() => void open(k)} disabled={busy !== null}><Pic kind={k} /><span className="h3">{t}</span><span className="d">{busy === k ? 'Открываем пример' : d}</span></button>)}</div>
    {own.length > 0 && <><h2 className="h3 eh">Последние анализы</h2><div className="card"><RunTable runs={own} /></div></>}
  </div>;
}

export function RunTable({ runs }: { runs: Run[] }) {
  return <div className="tw"><table><thead><tr><th>Анализ</th><th>Что</th><th>Состояние</th><th>Когда</th></tr></thead><tbody>{runs.map(r => <tr key={r.id}>
    <td><Link to={`/run/${r.id}`} className="open">{r.title}</Link></td><td>{KIND[r.kind]}</td><td><State run={r} /></td><td className="muted">{when(r.createdAt)}</td></tr>)}</tbody></table></div>;
}
export function State({ run: r }: { run: Run }) {
  if (r.state === 'failed') return <span className="pill bad">Не получилось</span>;
  if (r.state !== 'done') return <span className="pill blue">{r.stage || 'Идёт разбор'}</span>;
  const left = r.result!.findings.filter(f => f.status === 'new').length; return <span className="pill">{left ? adviceWord(left) : 'Всё разобрано'}</span>;
}

/** Маленькие схемы для карточек примеров: что было и что стало. */
function Pic({ kind }: { kind: Kind }) {
  const red = '#e5484d', blue = '#29a5db', ink = '#101010', soft = '#d6d6d6';
  return <span className="pic"><svg viewBox="0 0 324 158" aria-hidden="true">
    {kind === 'landing' && [0, 1].map(i => <g key={i} transform={`translate(${i ? 178 : 44} 24)`}><rect width="104" height="150" rx="12" fill="#fff" stroke="#dcdcdc" /><rect x="14" y="18" width={i ? 74 : 60} height="9" rx="4.5" fill={ink} /><rect x="14" y="34" width="50" height="6" rx="3" fill={soft} />{i ? <rect x="14" y="52" width="58" height="19" rx="9.5" fill={blue} /> : <rect x="12" y="52" width="80" height="34" rx="7" fill="none" stroke={red} strokeWidth="2" strokeDasharray="5 4" />}<rect x="14" y="98" width="76" height="40" rx="8" fill="#efefef" /></g>)}
    {kind === 'landing' && <path d="M156 80h14m-5-5 5 5-5 5" stroke={ink} strokeWidth="2.200" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
    {kind === 'quiz' && [0, 1, 2].map(i => <g key={i} transform={`translate(${36 + i * 88} 26)`} opacity={i === 1 ? .55 : 1}><rect width="76" height="112" rx="12" fill="#fff" stroke={i === 1 ? red : '#dcdcdc'} strokeWidth={i === 1 ? 2 : 1} /><rect x="12" y="16" width="46" height="8" rx="4" fill={ink} />{[0, 1, 2].map(j => <rect key={j} x="12" y={36 + j * 22} width="52" height="15" rx="7.5" fill={i === 2 && !j ? blue : '#efefef'} />)}{i === 1 && <path d="M10 100 66 12" stroke={red} strokeWidth="2.400" />}</g>)}
    {kind === 'funnel' && [236, 150, 58, 26].map((w, i) => <g key={i} transform={`translate(44 ${24 + i * 30})`}><rect width="236" height="20" rx="4" fill="#ececec" /><rect width={w} height="20" rx="4" fill={i === 2 ? red : blue} /></g>)}
  </svg></span>;
}
