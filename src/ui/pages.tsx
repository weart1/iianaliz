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

const TITLES: Record<string, string> = { '': 'Анализы', landing: 'Лендинги', quiz: 'Квизы', funnel: 'Воронки' };
const Empty = ({ t, d, to, b }: { t: string; d: string; to: string; b: string }) => <section className="card pad empty"><h2>{t}</h2><p className="muted">{d}</p><Link to={to} className="btn primary">{b}</Link></section>;
const busy = (r: Run[]) => r.some(x => x.state === 'queued' || x.state === 'running') ? 2000 : false as const;
const RANK = { high: 3, medium: 2, low: 1 };

export function Runs({ kind }: { kind: Kind | '' }) {
  const { api } = useApp(), q = useData(api.runs, 'runs', busy), list = q.data?.filter(r => !kind || r.kind === kind);
  return <div className="wrap"><div className="ph"><h1 className="page-title">{TITLES[kind] ?? 'Анализы'}</h1><Link to={kind ? `/new/${kind}` : '/new'} className="btn primary"><Icon n="plus" />Новый анализ</Link></div>
    {q.error && <p className="err">{q.error}</p>}{list && (list.length ? <div className="card"><RunTable runs={list} /></div> : <Empty t="Здесь пока пусто" d="Вставьте ссылку, и через минуту вы увидите, что исправить и как." to={kind ? `/new/${kind}` : '/new'} b="Разобрать страницу" />)}</div>;
}

export function Ideas() {
  const { api } = useApp(), q = useData(api.runs, 'runs', busy), [tab, setTab] = useState<'new' | 'accepted' | 'dismissed'>('new');
  const all = (q.data ?? []).flatMap(run => (run.result?.findings ?? []).map(f => ({ run, f }))), rows = all.filter(x => tab === 'accepted' ? x.f.status === 'accepted' || x.f.status === 'done' : x.f.status === tab).sort((a, b) => RANK[b.f.level] - RANK[a.f.level] || a.f.n - b.f.n);
  return <div className="wrap"><h1 className="page-title">Рекомендации</h1>{q.data && (!all.length ? <Empty t="Советов пока нет" d="Они появятся после первого анализа." to="/new" b="Разобрать страницу" /> : <div className="card"><div className="tabs" role="group" aria-label="Состояние">{([['new', 'Новые'], ['accepted', 'В задании'], ['dismissed', 'Не подходят']] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
    {rows.length ? <ul className="ideas">{rows.map(({ run, f }) => <li key={run.id + f.id}><Link to={`/run/${run.id}`}><Mini run={run} f={f} /><span className="tx"><b>{f.title}</b><small>{f.replace}</small></span><span className="rt"><span className={`lv ${f.level}`}>{LEVEL[f.level]}</span><small>{run.title}</small></span></Link></li>)}</ul> : <p className="pad muted">В этом списке ничего нет.</p>}</div>)}</div>;
}
const Mini = ({ run, f }: { run: Run; f: Finding }) => { const { api } = useApp(); return <span className="mini"><img src={api.file(run.id, f.before.file)} alt="" loading="lazy" />{f.after && <img src={api.file(run.id, f.after.file)} alt="" loading="lazy" />}</span>; };
const chosen = (r: Run) => (r.result?.findings ?? []).filter(f => f.status === 'accepted' || f.status === 'done');

export function Briefs() {
  const { api } = useApp(), q = useData(api.runs, 'runs'), list = q.data?.filter(r => chosen(r).length);
  return <div className="wrap"><h1 className="page-title">Задания</h1>{list && (list.length ? <div className="card tw"><table><thead><tr><th>Задание</th><th>Что</th><th>Правок</th><th>Когда</th></tr></thead><tbody>{list.map(r => <tr key={r.id}><td><Link to={`/brief/${r.id}`} className="open">{r.title}</Link></td><td>{KIND[r.kind]}</td><td>{chosen(r).length}</td><td className="muted">{when(r.createdAt)}</td></tr>)}</tbody></table></div> : <Empty t="Заданий пока нет" d="Откройте анализ и нажмите «Взять в задание» у нужных советов. Здесь появится готовый текст для Claude Code." to="/runs" b="Открыть анализы" />)}</div>;
}

export function BriefPage({ id }: { id: string }) {
  const { api, say } = useApp(), run = useData(() => api.run(id), `run-${id}`).data; if (!run) return <div className="wrap"><p className="muted load">Загружаем</p></div>;
  const list = chosen(run), text = brief(run, list);
  const copy = async () => { try { await navigator.clipboard.writeText(text); say('Задание скопировано'); } catch { const s = getSelection(), p = document.getElementById('brief'); if (s && p) { s.selectAllChildren(p); say('Текст выделен. Нажмите Ctrl+C'); } } };
  return <div className="wrap"><header className="rh"><div><Link to={`/run/${id}`} className="back"><Icon n="left" />{run.title}</Link><h1>Задание для Claude Code</h1><p className="meta muted">{adviceWord(list.length)} из анализа</p></div><div className="acts"><button className="btn primary" onClick={() => void copy()} disabled={!list.length}><Icon n="copy" />Скопировать</button></div></header>
    {list.length ? <section className="card pad"><p className="muted gap">Вставьте этот текст в Claude Code в папке с вашим сайтом.</p><pre id="brief" tabIndex={0}>{text}</pre></section> : <Empty t="В задании нет правок" d="Вернитесь к анализу и выберите советы." to={`/run/${id}`} b="К анализу" />}</div>;
}

type F = [keyof Profile, string, string, string?];
const GROUPS: [string, string, F[]][] = [
  ['Товар', 'По этим словам проверяем заголовки и предлагаем замены.', [['name', 'Название проекта', 'Например, магазин или бренд'], ['product', 'Что продаёте', 'Кофе в зёрнах по подписке'], ['offer', 'Главная фраза', 'Что это и какая польза, одной строкой', 'Её поставим в заголовок и покажем, как он будет выглядеть.']]],
  ['Рынок', 'Проверяем язык и валюту страницы. Выберите страну, язык и валюта подставятся сами.', [['country', 'Страна', 'Начните вводить название'], ['language', 'Язык покупателей', 'Выберите язык'], ['currency', 'Валюта', 'zł'], ['culture', 'Праздники и традиции', 'Рождество, пост, сезон подарков', 'Религию и традиции учитываем только для рынка в целом, а не для отдельных людей.']]],
  ['Покупатели и цена', 'Сравниваем цену с доходом и проверяем, не слишком ли она высока.', [['audience', 'Кто покупает', 'Работают из дома, пьют 2–3 чашки в день'], ['income', 'Доход в месяц', '6200'], ['price', 'Цена', '89'], ['period', 'За что цена', 'в месяц']]]
];
export function Market() {
  const { api, say } = useApp(), q = useData(api.profile, 'profile'), [p, set] = useState<Profile | null>(null), [raw, setRaw] = useState<Record<string, string>>({}), [wait, setWait] = useState(false);
  useEffect(() => { if (q.data && !p) { set(q.data); setRaw({ price: q.data.price?.toString() ?? '', income: q.data.income?.toString() ?? '' }); } }, [q.data, p]);
  if (!p) return <div className="wrap narrow"><h1 className="page-title">Рынок и товар</h1>{q.error && <p className="err">{q.error}</p>}</div>;
  const l = load(p), numeric = (k: keyof Profile): k is 'price' | 'income' => k === 'price' || k === 'income';
  const put = (k: keyof Profile, v: string) => { if (!numeric(k)) return set({ ...p, [k]: v }); const s = v.replace(/[^\d.,\s]/g, ''); setRaw({ ...raw, [k]: s }); const n = parseFloat(s.replace(/\s/g, '').replace(',', '.')); set({ ...p, [k]: n > 0 ? n : null }); };
  const place = placeOf(p.country), choose = (x: Place) => set({ ...p, country: x.name, language: x.langs[0], currency: x.currency });
  const pickers: Partial<Record<keyof Profile, (label: string, ph: string) => ReactNode>> = {
    country: (label, ph) => <Picker key="country" label={label} placeholder={ph} value={p.country} max={80} lead={place && <Flag of={place} />} find={findPlaces} onType={v => set({ ...p, country: v })} onPick={choose} row={x => ({ key: x.code, name: x.name, note: x.langs.join(', '), lead: <Flag of={x} /> })} />,
    language: (label, ph) => <Picker key="language" label={label} placeholder={ph} value={p.language} max={60} find={findLangs} onType={v => set({ ...p, language: v })} onPick={x => set({ ...p, language: x[0] })} row={x => ({ key: x[0], name: x[0], note: x[1] })}>
      {place && place.langs.length > 1 && <span className="langs" role="group" aria-label={`Языки страны ${place.name}`}>{place.langs.map(l => <button key={l} type="button" aria-pressed={p.language === l} onClick={() => set({ ...p, language: l })}>{l}</button>)}</span>}</Picker>
  };
  const save = async (e: FormEvent) => { e.preventDefault(); if (api.showcase) return say('В витрине данные не сохраняются'); setWait(true); try { await api.saveProfile(p); say('Сохранено. Новые анализы это учтут'); } catch (x) { say(x instanceof Error ? x.message : 'Не сохранилось'); } setWait(false); };
  return <form className="wrap narrow" onSubmit={save}><div className="ph"><h1 className="page-title">Рынок и товар</h1><button className="btn primary" disabled={wait}>Сохранить</button></div>
    {GROUPS.map(([t, d, fs]) => <section key={t} className="card pad form"><h2 className="h3">{t}</h2><p className="muted">{d}</p><div className="fields">{fs.map(([k, label, ph, hint]) => pickers[k]?.(label, ph) ?? <label key={k} className={hint || k === 'product' || k === 'audience' ? 'w' : ''}>{label}<input value={numeric(k) ? raw[k] ?? '' : p[k] as string} placeholder={ph} inputMode={numeric(k) ? 'decimal' : undefined} onChange={e => put(k, e.target.value)} />{hint && <small>{hint}</small>}</label>)}</div>
      {t.startsWith('Покупатели') && l !== null && <p className="load-row"><b>{num(l, 1)}%</b> месячного дохода уходит на вашу покупку. {l >= 10 ? 'Это заметная сумма: проверим, есть ли рассрочка или меньший пакет.' : 'Это небольшая сумма: цену незачем прятать.'}</p>}</section>)}<DropProduct /></form>;
}

/** Согласие на дообучение даёт и отзывает только хозяин кабинета. По умолчанию выключено. */
export function Privacy() {
  const { api, say } = useApp(), q = useData(api.consent, 'consent'), [wait, setWait] = useState(false), d = q.data, who = useData(api.account, 'account').data;
  const erase = async () => { if (!confirm('Удалить кабинет вместе со всеми анализами? Вернуть их будет нельзя.')) return; setWait(true); try { await api.removeAccount(); location.assign('/'); } catch (e) { say(e instanceof Error ? e.message : 'Не удалилось'); setWait(false); } };
  const flip = async () => { if (!d) return; if (d.allowed && !confirm('Отозвать согласие? Все примеры из ваших анализов сразу исключатся из дообучения.')) return; setWait(true); try { const r = await api.saveConsent(!d.allowed); q.set(() => r); say(r.allowed ? 'Согласие дано' : 'Согласие отозвано'); } catch (e) { say(e instanceof Error ? e.message : 'Не сохранилось'); } setWait(false); };
  return <div className="wrap narrow"><h1 className="page-title">Данные и согласия</h1>{q.error && <p className="err gap">{q.error}</p>}{d && <><section className="card pad gap"><div className="ph"><h2 className="h3" id="agree">Использовать мои анализы для дообучения</h2><button className="switch" role="switch" aria-checked={d.allowed} aria-labelledby="agree" disabled={wait} onClick={() => void flip()}><i /></button></div>
    <p>Если включить, советы, которые проверят эксперты, станут примерами, и платформа будет реже ошибаться. Это касается всех продуктов кабинета и прошлых анализов.</p><ul className="notes plain"><li>В пример попадают адрес сайта, тексты и размеры элементов страницы, страна, товар и оценка экспертов.</li><li>Почту и телефоны из текста страниц скрываем автоматически.</li><li>Анализ работает одинаково с согласием и без него.</li><li>Согласие можно отозвать в любой момент. Примеры сразу исключаются, а версии, которые на них учились, помечаются.</li></ul></section>
    <section className="card pad"><h2 className="h3">Что хранится</h2><p className="muted">{who?.hosted ? 'Снимки, разборы и данные экранов хранятся на нашем сервере. Другие клиенты их не видят, а команда видит содержимое только с вашего согласия выше.' : 'Снимки, разборы и данные экранов хранятся в папке data на вашем компьютере или в вашей базе.'} При удалении анализа удаляется всё, что к нему относится, вместе с примерами. Если подключён ключ Claude, снимок и текст страницы отправляются в API Anthropic вместе с вашим объяснением. Если подключена аналитика, туда же уходят общие цифры по странице, без данных о людях. Ключ аналитики хранится зашифрованным. Голос превращает в текст ваш браузер: Chrome, Edge и Safari могут отправлять запись на свои серверы. Мы получаем только текст.</p></section>{who?.email && <section className="card pad" style={{ marginTop: 17 }}><h2 className="h3">Удалить кабинет</h2><p className="muted" style={{ margin: '6px 0 14px' }}>Удалим вход {who.email}, все анализы и снимки.</p><button className="btn" disabled={wait} onClick={() => void erase()}><Icon n="trash" />Удалить кабинет</button></section>}</>}</div>;
}
