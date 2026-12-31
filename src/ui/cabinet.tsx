import { useEffect, useRef, useState, type FormEvent } from 'react';
import { PLANS, type PlanId } from '../engine/plans';
import { SERVICES, depthOf, share, trafficLines } from '../engine/traffic';
import { num, plural } from '../engine/words';
import type { Run, ServiceId } from '../engine/types';
import { Link, useAct, useApp, useData, when } from './ctx';
import { Icon } from './icons';

/** Выбор продукта в меню. У каждого продукта свой рынок, свои анализы и своя аналитика. */
export function Products() {
  const { api } = useApp(), q = useData(api.products, 'products'), { busy, run } = useAct(), box = useRef<HTMLDetailsElement>(null), d = q.data, cur = d?.items.find(p => p.id === d.current);
  useEffect(() => { const f = (e: Event) => { if (box.current?.open && (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current.contains(e.target as Node))) box.current.open = false; }; addEventListener('pointerdown', f); addEventListener('keydown', f); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', f); }; }, []);
  if (!d || !cur) return null;
  // Страница открывается заново, чтобы на экране не осталось данных прошлого продукта.
  const enter = (fn: () => Promise<unknown>, to = '/') => void run('product', async () => { await fn(); location.assign(to); });
  const add = () => { const name = prompt('Как называется продукт? Один товар для разных стран лучше вести как разные продукты.')?.trim(); if (name) enter(() => api.addProduct(name), '/market'); };
  return <details className="prod" ref={box}><summary title={cur.name}><Icon n="store" /><span className="t">{cur.name}</span><Icon n="down" /></summary><div className="prods">
    {d.items.map(p => <button key={p.id} disabled={!!busy} aria-current={p.id === cur.id || undefined} onClick={() => p.id === cur.id ? (box.current!.open = false) : enter(() => api.pickProduct(p.id))}><span>{p.name}<small>{[p.country, p.locked && 'только просмотр'].filter(Boolean).join(', ')}</small></span>{p.id === cur.id && <Icon n="check" />}</button>)}
    <button className="add" disabled={!!busy} onClick={add}><Icon n="plus" />Добавить продукт</button></div></details>;
}
/** Удаление выбранного продукта. Стоит внизу страницы «Рынок и товар». */
export function DropProduct() {
  const { api } = useApp(), d = useData(api.products, 'products').data, { busy, run } = useAct(); if (!d || d.items.length < 2 || d.current === 'main') return null;
  const name = d.items.find(p => p.id === d.current)?.name;
  return <section className="card pad gap"><h2 className="h3">Удалить продукт</h2><p className="muted btn-gap">Удалим «{name}», его анализы и подключение аналитики. Потраченные страницы не вернутся.</p><button type="button" className="btn" disabled={!!busy} onClick={() => { if (confirm(`Удалить продукт «${name}» со всеми анализами?`)) void run('drop', async () => { await api.removeProduct(d.current); location.assign('/'); }); }}><Icon n="trash" />Удалить продукт</button></section>;
}

const ABOUT: Record<PlanId, { who: string; more: string }> = {
  free: { who: 'Проверить на своей странице', more: 'Полный отчёт, ничего не скрыто' },
  starter: { who: 'Для одного проекта', more: 'Хватит на пять воронок по 4 страницы' },
  pro: { who: 'Когда вы отвечаете за результат', more: 'Хватит на 15 воронок по 4 страницы' },
  elite: { who: 'Для агентств, где много клиентов', more: 'Ваши анализы идут первыми в очереди' }
};
const EVERY = ['Лендинги, квизы и воронки', 'Слабые места отмечены на странице', 'Вид до и после исправления', 'Причина и насколько мы уверены', 'Проверки под страну, язык и цену', 'Задание для разработчика или Claude Code', 'Телефон и компьютер', 'PostHog, Google Analytics или Plausible'];
export function PlanPage() {
  const { api } = useApp(), q = useData(api.products, 'products'), d = q.data, mine = d?.plan;
  return <div className="wrap"><h1 className="page-title">Тариф</h1>{q.error && <p className="err">{q.error}</p>}
    {d && !mine && <section className="card pad gap"><p>В этом кабинете пределов нет. Тарифы действуют для клиентов, которые зарегистрировались на сайте.</p></section>}
    {mine && <section className="card pad gap"><h2 className="h3">Сейчас: {PLANS[mine.id].name}</h2><p className="usage">Страниц {PLANS[mine.id].once ? 'за всё время' : 'в этом месяце'}: <b>{mine.used} из {PLANS[mine.id].pages}</b></p><div className="meter" aria-hidden="true"><span style={{ width: `${Math.min(100, mine.used / PLANS[mine.id].pages * 100)}%` }} /></div><p className="muted">Лендинг и квиз занимают одну страницу, воронка столько, сколько в ней ссылок. Повторный анализ тоже считается. Неудачные анализы и учебные примеры бесплатны.{!PLANS[mine.id].once && ' Лимит обновляется первого числа.'}</p></section>}
    <div className="plans">{[PLANS.pro, PLANS.free, PLANS.starter, PLANS.elite].map(p => <section key={p.id} className={`card pad ${p.id}${p.id === mine?.id ? ' mine' : ''}`}><div className="ptop"><h2>{p.name}</h2>{p.id === mine?.id ? <span className="pill blue">ваш тариф</span> : p.id === 'pro' && <span className="pill blue">лучший тариф</span>}</div><p className="for">{ABOUT[p.id].who}</p><p className="price"><b>${p.price}</b>{p.price > 0 && ' в месяц'}</p><p className="per">{p.price ? `$${(p.price / p.pages).toFixed(2)} за страницу` : 'Карта не нужна'}</p>
      <ul className="oks">{[<><b>{plural(p.pages, 'страница', 'страницы', 'страниц')}</b> {p.once ? 'один раз' : 'каждый месяц'}</>, <><b>{plural(p.products, 'продукт', 'продукта', 'продуктов')}</b>{p.products > 1 ? ', у каждого свой рынок и аналитика' : ' со своим рынком'}</>, <><b>{plural(p.queue, 'анализ', 'анализа', 'анализов')}</b> можно поставить в очередь сразу</>, ABOUT[p.id].more].map((x, i) => <li key={i}><Icon n="check" /><span>{x}</span></li>)}</ul></section>)}</div>
    <section className="card pad all"><h2 className="h3">Есть в каждом тарифе, даже в Free</h2><ul className="oks">{EVERY.map(x => <li key={x}><Icon n="check" /><span>{x}</span></li>)}</ul></section>
    {mine && <p className="muted foot-note">Оплату на сайте ещё подключаем, поэтому сменить тариф самостоятельно пока нельзя.</p>}</div>;
}

type Field = [string, string, string]; // имя, подпись, пример
const SETUP: Record<ServiceId, { fields: Field[]; secret: Field; steps: string[] }> = {
  posthog: { fields: [['project', 'Номер проекта', '12345']], secret: ['secret', 'Личный ключ API', 'phx_…'], steps: ['В PostHog откройте настройки аккаунта, раздел Personal API keys, и создайте ключ.', 'Дайте ключу одно право: Query, Read. Больше ничего не нужно.', 'Номер проекта виден в адресе страницы после /project/.'] },
  ga4: { fields: [['property', 'Property ID', '123456789']], secret: ['secret', 'Ключ сервисного аккаунта, весь текст файла JSON', '{ "type": "service_account", … }'], steps: ['В Google Cloud включите Google Analytics Data API, создайте сервисный аккаунт и скачайте его ключ в формате JSON.', 'В Google Analytics откройте Admin, Property access management и добавьте почту этого аккаунта с ролью Viewer.', 'Property ID указан там же, в Property details. Это число, а не код вида G-XXXX.'] },
  plausible: { fields: [['site', 'Сайт в Plausible', 'example.com']], secret: ['secret', 'Ключ Stats API', 'ключ'], steps: ['В Plausible откройте настройки аккаунта, раздел API Keys, и создайте ключ типа Stats API.', 'Сайт укажите так, как он записан в Plausible.'] }
};
export function Analytics() {
  const { api, go } = useApp(), q = useData(async () => ({ now: await api.analytics() }), 'analytics'), { busy, run } = useAct(), [s, setS] = useState<ServiceId>('posthog'), [f, setF] = useState<Record<string, string>>({ region: 'us' }), now = q.data?.now;
  const pages = useData(async () => now ? api.pages() : [], `pages-${now?.service}-${now?.at}`), set = SETUP[s];
  const save = (e: FormEvent) => { e.preventDefault(); void run('save', async () => { const names = [...set.fields.map(x => x[0]), ...(s === 'posthog' ? ['region'] : [])]; const c = await api.connect(s, Object.fromEntries(names.map(n => [n, f[n] ?? ''])), f.secret ?? ''); setF({ region: 'us' }); q.set(() => ({ now: c })); }, `${SERVICES[s]} подключён`); };
  return <div className="wrap narrow"><h1 className="page-title">Аналитика</h1>{q.error && <p className="err">{q.error}</p>}
    {q.data && !now && <><p className="muted lead-text">Подключите сервис, где считаются посетители. Мы сами возьмём числа для воронки и покажем, с чего заходят люди и докуда докручивают.</p>
      <form className="card pad form" onSubmit={save}><div className="seg" role="group" aria-label="Сервис">{(Object.keys(SERVICES) as ServiceId[]).map(k => <button key={k} type="button" aria-pressed={s === k} onClick={() => { setS(k); setF({ region: 'us' }); }}>{SERVICES[k]}</button>)}</div>
        <ol className="how">{set.steps.map(t => <li key={t}>{t}</li>)}</ol>
        {s === 'posthog' && <div className="seg small" role="group" aria-label="Где ваш PostHog">{[['us', 'us.posthog.com'], ['eu', 'eu.posthog.com']].map(([k, t]) => <button key={k} type="button" aria-pressed={f.region === k} onClick={() => setF({ ...f, region: k })}>{t}</button>)}</div>}
        <div className="fields">{set.fields.map(([k, l, ph]) => <label key={k} className="w">{l}<input required value={f[k] ?? ''} placeholder={ph} autoComplete="off" onChange={e => setF({ ...f, [k]: e.target.value })} /></label>)}
          <label className="w">{set.secret[1]}{s === 'ga4' ? <textarea className="area" required rows={5} spellCheck={false} value={f.secret ?? ''} placeholder={set.secret[2]} onChange={e => setF({ ...f, secret: e.target.value })} /> : <input required type="password" autoComplete="off" value={f.secret ?? ''} placeholder={set.secret[2]} onChange={e => setF({ ...f, secret: e.target.value })} />}<small>Ключ храним зашифрованным и обратно не показываем. Читаем только общие цифры по страницам, без данных об отдельных людях.</small></label></div>
        <button className="btn primary gap-top" disabled={!!busy}>{busy ? 'Проверяем' : 'Подключить'}</button></form></>}
    {now && <><section className="card pad gap"><div className="ph"><div><h2 className="h3">{SERVICES[now.service]}</h2><p className="muted">{[now.settings.project && `проект ${now.settings.project}`, now.settings.property && `property ${now.settings.property}`, now.settings.site, now.settings.email].filter(Boolean).join(', ')}</p></div><button className="btn" disabled={!!busy} onClick={() => { if (confirm(`Отключить ${SERVICES[now.service]}? Прошлые анализы останутся.`)) void run('off', async () => { await api.disconnect(); q.set(() => ({ now: null })); }, 'Отключено'); }}>Отключить</button></div>
      {now.error ? <p className="err">{now.error}</p> : <p className="ok-line"><Icon n="check" />Работает. Последняя проверка {when(now.at)}</p>}<p className="muted gap-top">Подключение относится к выбранному продукту. Новые анализы возьмут цифры за последние 30 дней.</p></section>
      <h2 className="h3 eh">Самые посещаемые страницы</h2>{pages.error ? <p className="err">{pages.error}</p> : !pages.data ? <p className="muted load">Загружаем</p> : !pages.data.length ? <p className="card pad muted">За 30 дней посещений нет. Проверьте, что выбран нужный проект.</p> : <div className="card tw"><table><thead><tr><th>Страница</th><th className="r">Посетителей</th><th className="r">С телефона</th><th><span className="sr">Действия</span></th></tr></thead><tbody>{pages.data.map(p => { const ph = share(p, 'phone'); return <tr key={p.site + p.page}><td className="addr">{p.site}{p.page}</td><td className="r">{num(p.visitors)}</td><td className="r">{ph === null ? '' : `${num(ph * 100)}%`}</td><td className="r"><button className="btn" onClick={() => go(`/new/landing?url=${encodeURIComponent(`https://${p.site}${p.page}`)}`)}>Разобрать</button></td></tr>; })}</tbody></table></div>}</>}
  </div>;
}

/** Цифры из аналитики внутри отчёта. */
export function TrafficCard({ run }: { run: Run }) {
  const r = run.result!, t = r.traffic; if (!t) return null;
  const rows = t.pages.map((p, i) => ({ p, s: r.screens[i] })).filter(x => x.s?.url);
  return <section className="card pad traffic"><h2>Что показывает {SERVICES[t.service]}</h2><p className="muted">Посетители за 30 дней до анализа.{run.kind === 'funnel' && ' Для каждой страницы считаем всех, кто её открыл, даже если человек пришёл не с прошлого шага.'}</p>
    {rows.map(({ p, s }, i) => { const ph = p && share(p, 'phone'), d = depthOf(p), page = r.screens[i], below = p && d !== null && run.kind !== 'quiz' ? r.findings.filter(f => f.screen === page.n && f.box.y > d * page.h).length : 0; return <div key={i} className="tr">{rows.length > 1 && <h3>{s.title}</h3>}{!p ? <p className="muted">Посещений этой страницы не нашли. Проверьте, что она в том же проекте.</p> : <><dl><div><dt>Посетителей</dt><dd>{num(p.visitors)}</dd></div>{ph !== null && <div><dt>С телефона</dt><dd>{num(ph * 100)}%</dd></div>}{d !== null && <div><dt>Докручивают до</dt><dd>{num(d * 100)}%</dd></div>}{p.seconds !== null && p.visitors >= 30 && <div><dt>На странице</dt><dd>{num(Math.round(p.seconds))} с</dd></div>}</dl>{trafficLines(p, run.device, below).map(x => <p key={x} className="tl"><Icon n="bulb" />{x}</p>)}</>}</div>; })}</section>;
}

export function Clients() {
  const { api } = useApp(), q = useData(() => api.admin.get('clients'), 'clients'), { busy, run } = useAct();
  return <div className="wrap wide"><h1 className="page-title">Клиенты</h1>{q.error && <p className="err">{q.error}</p>}{q.data && (!q.data.length ? <p className="card pad muted">Пока никто не зарегистрировался.</p> : <div className="card tw"><table><thead><tr><th>Почта</th><th>Тариф</th><th className="r">Страниц</th><th className="r">Продуктов</th><th className="r">Анализов</th><th>Последний вход</th></tr></thead><tbody>{q.data.map(c => <tr key={c.id}><td>{c.email}</td><td><select aria-label={`Тариф клиента ${c.email}`} value={c.plan} disabled={!!busy} onChange={e => { const plan = e.target.value as PlanId; void run(`c${c.id}`, async () => { await api.admin.post('client-plan', { id: c.id, plan }); q.reload(); }, `Тариф изменён на ${PLANS[plan].name}`); }}>{Object.values(PLANS).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td><td className="r">{c.used} из {PLANS[c.plan].pages}</td><td className="r">{c.products} из {PLANS[c.plan].products}</td><td className="r">{c.runs}</td><td className="muted nw">{when(c.lastAt)}</td></tr>)}</tbody></table></div>)}<p className="muted foot-note">Оплаты на сайте пока нет, поэтому тариф меняете вы.</p></div>;
}
