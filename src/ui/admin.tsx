import { useState, type FormEvent, type ReactNode } from 'react';
import { ROLES, can, type Perm, type Role, type Views } from '../admin/shared';
import { PLANS, type PlanId } from '../engine/plans';
import { Link, useAct, useApp, useData } from './ctx';
import { KIND, num, plural, when } from './ru';
import { Icon, type IconName } from './icons';
import { Examples, Facts, Review, Task, Training, VersionPage, Versions } from './train';

export type Nav = [string, string, IconName, [string, string][]?, Perm?];
export const ADMIN_NAV: Nav[] = [
  ['/admin', 'Обзор', 'home'], ['/admin/runs', 'Анализы', 'inbox'], ['/admin/review', 'Проверка', 'eye', undefined, 'review'],
  ['/admin/training', 'Дообучение', 'cap', [['/admin/examples', 'Примеры'], ['/admin/versions', 'Версии']], 'examples'],
  ['/admin/facts', 'База знаний', 'book'], ['/admin/consents', 'Согласия', 'shield', undefined, 'consents'], ['/admin/journal', 'Журнал', 'scroll', undefined, 'journal'], ['/admin/clients', 'Клиенты', 'store', undefined, 'team'], ['/admin/feedback', 'Отзывы', 'bulb', undefined, 'team'], ['/admin/team', 'Команда', 'users', undefined, 'team']
];

export function Admin({ page }: { page: string }) {
  const { seat } = useApp(), { me: s, error, reload } = seat;
  if (error) return <Gate title="Админка не открылась"><p className="muted">{error}</p><button className="btn" onClick={() => void reload()}>Попробовать ещё раз</button></Gate>;
  if (!s) return <div className="wrap"><p className="muted load">Загружаем</p></div>;
  if (s.state === 'setup') return <Setup code={!!s.needCode} />;
  if (!s.me) return <Login />;
  if (s.me.need === 'password') return <Gate title="Придумайте свой пароль" text="Сейчас у вас временный пароль."><Password first /></Gate>;
  if (s.me.need === 'totp') return <Gate title="Включите вход по коду" text="Админка открыта в интернете, поэтому одного пароля мало."><Totp /></Gate>;
  if (page === '') return <Overview />;
  if (page === 'runs') return <AllRuns />;
  if (page === 'review') return <Review />;
  if (page.startsWith('task-')) return <Task key={page} at={page.slice(5)} />;
  if (page === 'training') return <Training />;
  if (page === 'examples') return <Examples />;
  if (page === 'versions') return <Versions />;
  if (page.startsWith('version-')) return <VersionPage key={page} n={Number(page.slice(8))} />;
  if (page === 'facts') return <Facts />;
  if (page === 'consents') return <Consents />;
  if (page === 'journal') return <Journal />;
  if (page === 'clients') return <Clients />;
  if (page === 'feedback') return <Feedbacks />;
  if (page === 'team') return <Team />;
  if (page === 'account') return <Account />;
  return <div className="wrap"><h1 className="page-title">Такого раздела нет</h1><Link to="/admin" className="btn">К обзору</Link></div>;
}

export const Trouble = ({ title, error }: { title: string; error: string }) => <div className="wrap"><h1 className="page-title">{title}</h1><p className="muted">{error}</p></div>;
const Gate = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => <div className="gate"><section className="card pad form"><h1>{title}</h1>{text && <p className="muted">{text}</p>}{children}</section></div>;
type Field = { k: string; label: string; type?: string; auto?: string; hint?: string; mode?: 'numeric' };
/** Простая форма входа: поля, кнопка, ошибка рядом. */
function Ask({ fields, button, send }: { fields: Field[]; button: string; send: (v: Record<string, string>) => Promise<unknown> }) {
  const [v, set] = useState<Record<string, string>>({}), [error, fail] = useState(''), [wait, setWait] = useState(false);
  const go = async (e: FormEvent) => { e.preventDefault(); setWait(true); fail(''); try { await send(v); } catch (x) { fail(x instanceof Error ? x.message : 'Не получилось'); } setWait(false); };
  return <form onSubmit={go} className="ask">{fields.map(f => <label key={f.k}>{f.label}<input required type={f.type ?? 'text'} autoComplete={f.auto ?? 'off'} inputMode={f.mode} value={v[f.k] ?? ''} onChange={e => set({ ...v, [f.k]: e.target.value })} />{f.hint && <small>{f.hint}</small>}</label>)}{error && <p className="err" role="alert">{error}</p>}<button className="btn primary" disabled={wait}>{button}</button></form>;
}
function Setup({ code }: { code: boolean }) {
  const { api, seat } = useApp(), f: Field[] = [{ k: 'name', label: 'Как вас зовут', auto: 'name' }, { k: 'login', label: 'Имя для входа', auto: 'username' }, { k: 'password', label: 'Пароль', type: 'password', auto: 'new-password', hint: 'От 10 знаков. Удобно взять несколько слов.' }]; if (code) f.push({ k: 'code', label: 'Код из журнала сервера', mode: 'numeric' });
  return <Gate title="Создайте владельца" text="Это первый вход в админку. Владелец может всё и приглашает остальных."><Ask fields={f} button="Создать и войти" send={async v => { await api.admin.post('setup', v); await seat.reload(); }} /></Gate>;
}
function Login() {
  const { api, seat } = useApp(), [code, need] = useState(false), f: Field[] = [{ k: 'login', label: 'Имя для входа', auto: 'username' }, { k: 'password', label: 'Пароль', type: 'password', auto: 'current-password' }]; if (code) f.push({ k: 'code', label: 'Код из приложения', auto: 'one-time-code', mode: 'numeric' });
  return <Gate title="Вход в админку"><Ask fields={f} button="Войти" send={async v => { const r = await api.admin.post<{ need?: string }>('login', v); if (r.need) need(true); else await seat.reload(); }} /></Gate>;
}
function Password({ first }: { first?: boolean }) {
  const { api, seat, say } = useApp();
  return <Ask fields={[{ k: 'was', label: first ? 'Временный пароль' : 'Текущий пароль', type: 'password', auto: 'current-password' }, { k: 'now', label: 'Новый пароль', type: 'password', auto: 'new-password', hint: 'От 10 знаков' }]} button="Сменить пароль" send={async v => { await api.admin.post('password', v); say('Пароль сменён'); await seat.reload(); }} />;
}
function Totp() {
  const { api, seat, say } = useApp(), { busy, run } = useAct(), [q, set] = useState<{ secret: string; svg: string } | null>(null);
  if (!q) return <button className="btn primary" disabled={!!busy} onClick={() => void run('totp', async () => set(await api.admin.post('totp-start')))}>Показать код для приложения</button>;
  return <div className="totp"><img src={`data:image/svg+xml,${encodeURIComponent(q.svg)}`} width={180} height={180} alt="Код для приложения с одноразовыми паролями" /><div><p>Отсканируйте картинку приложением для кодов или введите ключ вручную:</p><p className="key">{q.secret}</p><Ask fields={[{ k: 'code', label: 'Шесть цифр из приложения', auto: 'one-time-code', mode: 'numeric' }]} button="Включить" send={async v => { await api.admin.post('totp-on', v); say('Вход по коду включён'); await seat.reload(); }} /></div></div>;
}
function Account() {
  const { api, seat, go, say } = useApp(), me = seat.me!.me!, { busy, run } = useAct();
  return <div className="wrap narrow"><div className="ph"><h1 className="page-title">Мой вход</h1><button className="btn" disabled={!!busy} onClick={() => void run('out', async () => { await api.admin.post('logout'); await seat.reload(); go('/admin'); })}>Выйти</button></div>
    <section className="card pad gap"><h2 className="h3">{me.name}</h2><p className="muted">{ROLES[me.role][0]}. {ROLES[me.role][1]}.</p></section>
    <section className="card pad form"><h2 className="h3">Пароль</h2><Password /></section>
    <section className="card pad form"><h2 className="h3">Вход по коду</h2>{me.totp ? <><p className="muted">Включён. При входе нужен код из приложения.</p><Ask fields={[{ k: 'password', label: 'Пароль', type: 'password', auto: 'current-password' }]} button="Выключить" send={async v => { await api.admin.post('totp-off', v); say('Вход по коду выключен'); await seat.reload(); }} /></> : <><p className="muted">Даже если кто-то узнает пароль, без телефона он не войдёт.</p><Totp /></>}</section></div>;
}

export function NextCard({ next }: { next: Views['overview']['next'] }) {
  return <section className="card pad next"><div><small>Следующий шаг</small><h2>{next.title}</h2><p className="muted">{next.text}</p></div>{next.to && next.button && <Link to={next.to} className="btn primary">{next.button}<Icon n="right" /></Link>}</section>;
}
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
function Overview() {
  const { api, seat } = useApp(), q = useData(() => api.admin.get('overview'), 'overview'), d = q.data; if (!d) return q.error ? <Trouble title="Обзор" error={q.error} /> : <div className="wrap"><h1 className="page-title">Обзор</h1></div>;
  const s = d.stats, top = Math.max(4, ...d.days.map(x => x.done + x.failed)), role = seat.me!.me!.role, all = d.days.reduce((n, x) => n + x.done + x.failed, 0);
  return <div className="wrap"><h1 className="page-title">Обзор</h1>
    {d.alerts.length > 0 && <ul className="card alerts gap" aria-label="Требует внимания">{d.alerts.map(a => <li key={a.text}><Link to={a.to}><Icon n="alert" /><span>{a.text}</span><Icon n="right" /></Link></li>)}</ul>}
    <NextCard next={d.next} />
    <div className="stats">
      <Stat name="Анализов за неделю" value={num(s.runs)} note={s.failed ? `Не удалось: ${s.failed}` : 'Все прошли успешно'} />
      <Stat name="Полезных советов" value={s.useful === null ? 'Нет оценок' : `${num(s.useful)}%`} note={s.graded ? `По ${plural(s.graded, 'оценке', 'оценкам', 'оценкам')} экспертов за неделю` : 'Появится после проверки'} />
      <Stat name="Расход на Claude" value={s.usd ? `$${s.usd.toFixed(2)}` : '$0'} note={s.budget ? `С начала месяца, предел $${s.budget}` : 'С начала месяца'} />
      <Stat name="Работает версия" value={String(d.live)} note={d.trial ? `Версия ${d.trial} на пробном запуске` : 'Пробного запуска нет'} />
    </div>
    <section className="card pad"><h2 className="h3">Анализы по дням</h2><p className="muted">{all ? 'За последние две недели' : 'За последние две недели анализов не было'}</p>
      {all > 0 && <div className="days" role="img" aria-label={`Анализов за 14 дней: ${all}. ${d.days.filter(x => x.done + x.failed).map(x => `${dayName(x.day)}: ${x.done + x.failed}`).join(', ')}`}>{d.days.map((x, i) => <div key={x.day} className="day" tabIndex={-1}><span className="tip">{dayName(x.day)}: {plural(x.done + x.failed, 'анализ', 'анализа', 'анализов')}{x.failed ? `, не удалось ${x.failed}` : ''}</span><i style={{ height: `${(x.done + x.failed) / top * 100}%` }} /><small>{i % 3 === 1 ? dayName(x.day) : ''}</small></div>)}</div>}</section>
    {can(role, 'examples') && <p className="more"><Link to="/admin/training">Как платформа учится<Icon n="right" /></Link></p>}</div>;
}
const Stat = ({ name, value, note }: { name: string; value: string; note: string }) => <section className="card stat"><h2>{name}</h2><b>{value}</b><p className="muted">{note}</p></section>;

const STATE: Record<string, [string, string]> = { queued: ['В очереди', ''], running: ['Идёт', 'blue'], done: ['Готов', ''], failed: ['Ошибка', 'bad'] };
function AllRuns() {
  const { api, seat } = useApp(), role = seat.me!.me!.role, [tab, setTab] = useState(''), { busy, run } = useAct(), q = useData(() => api.admin.get('runs'), 'admin-runs', d => d.some(r => r.state === 'queued' || r.state === 'running') ? 2000 : false); if (!q.data) return q.error ? <Trouble title="Анализы" error={q.error} /> : <div className="wrap"><h1 className="page-title">Анализы</h1></div>;
  const list = q.data.filter(r => !tab || r.state === tab);
  return <div className="wrap wide"><h1 className="page-title">Анализы</h1><div className="card"><div className="tabs" role="group" aria-label="Состояние">{([['', 'Все'], ['done', 'Готовые'], ['failed', 'С ошибкой']] as const).map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>
    {!list.length ? <p className="pad muted">Здесь пока ничего нет.</p> : <div className="tw"><table><thead><tr><th>Анализ</th><th>Состояние</th><th>Версия</th><th className="r">Советов</th><th className="r">Оценено</th><th className="r">Время</th><th className="r">Claude</th><th>Когда</th><th><span className="sr">Действия</span></th></tr></thead><tbody>{list.map(r => <tr key={r.id}>
      <td>{r.title === null ? <span>{KIND[r.kind]} <span className="muted">{r.id.slice(0, 6)}</span></span> : r.state === 'done' ? <Link to={`/run/${r.id}`} className="open">{r.title}</Link> : r.title}{r.demo && <small className="muted"> учебный</small>}{r.error && role !== 'support' && <small className="line muted">{r.error}</small>}</td>
      <td><span className={`pill ${STATE[r.state][1]}`} title={r.stage}>{STATE[r.state][0]}</span></td><td>{r.version ?? ''}</td><td className="r">{r.state === 'done' ? r.findings : ''}</td><td className="r">{r.graded || ''}</td><td className="r">{r.seconds === null ? '' : `${Math.round(r.seconds)} с`}</td><td className="r">{r.usd === null ? '' : `$${r.usd.toFixed(2)}`}</td><td className="muted nw">{when(r.createdAt)}</td>
      <td>{can(role, 'retry') && (r.state === 'failed' || r.state === 'done') && <button className="btn icon" disabled={!!busy} aria-label="Запустить заново" title="Запустить заново" onClick={() => void run(r.id, async () => { await api.admin.post('retry', { run: r.id }); q.reload(); }, 'Запущен заново')}><Icon n="history" /></button>}</td></tr>)}</tbody></table></div>}</div></div>;
}

function Consents() {
  const { api } = useApp(), q = useData(() => api.admin.get('consents'), 'consents'), d = q.data; if (!d) return q.error ? <Trouble title="Согласия" error={q.error} /> : <div className="wrap"><h1 className="page-title">Согласия</h1></div>;
  return <div className="wrap narrow"><h1 className="page-title">Согласия</h1><section className="card pad gap"><div className="ph"><div><h2 className="h3">Дообучение на анализах кабинета</h2><p className="muted">{d.at ? `${d.allowed ? 'Разрешено' : 'Запрещено'} ${when(d.at)}` : 'Согласия ещё не спрашивали, поэтому считается, что его нет'}</p></div><span className={`pill ${d.allowed ? 'blue' : ''}`}>{d.allowed ? 'Разрешено' : 'Нет согласия'}</span></div>
    <p className="gap-top">Решает хозяин кабинета на странице <Link to="/privacy" className="text">«Данные и согласия»</Link>. Из админки согласие включить нельзя.</p></section>
    <section className="card pad gap"><h2 className="h3">Что из этого следует</h2><dl className="facts2"><div><dt>Примеров всего</dt><dd>{d.examples}</dd></div><div><dt>Исключено из-за отзыва</dt><dd>{d.excluded}</dd></div><div><dt>Версии, которые на них учились</dt><dd>{d.versions.length ? d.versions.map((v, i) => <span key={v}>{i > 0 && ', '}<Link to={`/admin/version-${v}`} className="text">{v}</Link></span>) : 'нет'}</dd></div></dl></section>
    {d.history.length > 0 && <section className="card tw"><table><thead><tr><th>История</th><th>Когда</th></tr></thead><tbody>{d.history.map(h => <tr key={h.at}><td>{h.allowed ? 'Согласие дано' : 'Согласие отозвано'}</td><td className="muted">{when(h.at)}</td></tr>)}</tbody></table></section>}</div>;
}
function Journal() {
  const { api } = useApp(), [text, setText] = useState(''), [find, setFind] = useState(''), q = useData(() => api.admin.get('journal', find ? { q: find } : undefined), `journal-${find}`);
  return <div className="wrap"><h1 className="page-title">Журнал</h1><div className="card"><form className="finder" onSubmit={e => { e.preventDefault(); setFind(text.trim()); }}><input type="search" value={text} placeholder="Имя, действие или номер версии" aria-label="Поиск по журналу" onChange={e => setText(e.target.value)} /><button className="btn">Найти</button></form>
    {q.error ? <p className="pad muted">{q.error}</p> : !q.data ? null : q.data.length ? <div className="tw"><table><thead><tr><th>Когда</th><th>Кто</th><th>Что</th><th>Подробности</th></tr></thead><tbody>{q.data.map(j => <tr key={j.id}><td className="muted nw">{when(j.at)}</td><td>{j.who} <span className="muted">{j.role}</span></td><td>{j.action}</td><td className="muted">{j.detail}</td></tr>)}</tbody></table></div> : <p className="pad muted">Ничего не нашлось.</p>}</div><p className="muted foot-note">Записи нельзя изменить или удалить.</p></div>;
}
function Team() {
  const { api, say } = useApp(), q = useData(() => api.admin.get('team'), 'team'), { busy, run } = useAct(), [add, setAdd] = useState(false), [role, setRole] = useState<Role>('expert'), [pass, setPass] = useState<{ name: string; password: string } | null>(null); if (!q.data) return q.error ? <Trouble title="Команда" error={q.error} /> : <div className="wrap"><h1 className="page-title">Команда</h1></div>;
  const set = (id: number, r: Role, active: boolean) => void run(`m${id}`, async () => { await api.admin.post('member-set', { id, role: r, active }); q.reload(); }, 'Доступ изменён');
  return <div className="wrap"><div className="ph"><h1 className="page-title">Команда</h1><button className="btn primary" onClick={() => setAdd(a => !a)}><Icon n="plus" />Добавить человека</button></div>
    {pass && <section className="card pad gap secret"><h2 className="h3">Временный пароль для: {pass.name}</h2><p className="key">{pass.password}</p><p className="muted">Передайте его лично. Второй раз мы его не покажем. При первом входе человек задаст свой.</p><button className="btn" onClick={() => setPass(null)}>Готово</button></section>}
    {add && <section className="card pad form"><h2 className="h3">Новый человек</h2><label className="role">Роль<select value={role} onChange={e => setRole(e.target.value as Role)}>{(Object.keys(ROLES) as Role[]).map(r => <option key={r} value={r}>{ROLES[r][0]}</option>)}</select><small>{ROLES[role][1]}</small></label><Ask fields={[{ k: 'name', label: 'Имя' }, { k: 'login', label: 'Имя для входа', hint: 'Латиницей или по-русски, от двух знаков' }]} button="Создать вход" send={async v => { const r = await api.admin.post<{ password: string }>('member-add', { ...v, role }); setPass({ name: v.name, password: r.password }); setAdd(false); q.reload(); }} /></section>}
    <div className="card tw"><table><thead><tr><th>Человек</th><th>Роль</th><th>Вход</th><th><span className="sr">Действия</span></th></tr></thead><tbody>{q.data.map(m => <tr key={m.id} className={m.active ? '' : 'dim'}><td><b className="open">{m.name}</b> <span className="muted">{m.login}</span></td>
      <td>{m.self ? ROLES[m.role][0] : <select className="inline" aria-label={`Роль: ${m.name}`} value={m.role} disabled={!!busy || !m.active} onChange={e => set(m.id, e.target.value as Role, true)}>{(Object.keys(ROLES) as Role[]).map(r => <option key={r} value={r}>{ROLES[r][0]}</option>)}</select>}</td>
      <td><span className="muted">{!m.active ? 'Доступ закрыт' : m.temporary ? 'Временный пароль' : m.totp ? 'Пароль и код' : 'Только пароль'}</span></td>
      <td>{!m.self && <span className="acts"><button className="btn" disabled={!!busy} onClick={() => { if (confirm(`Сбросить пароль: ${m.name}? Прежний перестанет работать сразу.`)) void run(`p${m.id}`, async () => { const r = await api.admin.post<{ password: string }>('member-reset', { id: m.id }); setPass({ name: m.name, password: r.password }); q.reload(); }); }}>Сбросить пароль</button><button className="btn" disabled={!!busy} onClick={() => set(m.id, m.role, !m.active)}>{m.active ? 'Закрыть доступ' : 'Открыть доступ'}</button></span>}</td></tr>)}</tbody></table></div>
    {q.data.filter(m => m.active && can(m.role, 'review')).length < 2 && <p className="notice"><Icon n="bulb" />Добавьте второго эксперта: примеры, в которых сошлись двое, надёжнее. Пока вы один, каждый совет придётся подтвердить ещё раз через сутки.</p>}</div>;
}

function Feedbacks() {
  const { api } = useApp(), q = useData(() => api.admin.get('feedback'), 'feedback');
  return <div className="wrap"><h1 className="page-title">Отзывы</h1>{q.error && <p className="err">{q.error}</p>}{q.data && !q.data.length && <p className="card pad muted">Отзывов пока нет. Окно с вопросами появляется у клиента после двух готовых анализов.</p>}
    {q.data?.map(f => <section key={f.id} className="card pad gap"><p className="muted">{f.email}, {PLANS[f.plan].name}, {new Date(f.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>{f.want && <div><h2 className="h3">Что хочет видеть</h2><p className="said">{f.want}</p></div>}{f.improve && <div><h2 className="h3">Что улучшить</h2><p className="said">{f.improve}</p></div>}</section>)}</div>;
}
function Clients() {
  const { api } = useApp(), q = useData(() => api.admin.get('clients'), 'clients'), { busy, run } = useAct();
  return <div className="wrap wide"><h1 className="page-title">Клиенты</h1>{q.error && <p className="err">{q.error}</p>}{q.data && (!q.data.length ? <p className="card pad muted">Пока никто не зарегистрировался.</p> : <div className="card tw"><table><thead><tr><th>Почта</th><th>Тариф</th><th className="r">Страниц</th><th className="r">Продуктов</th><th className="r">Анализов</th><th>Последний вход</th></tr></thead><tbody>{q.data.map(c => <tr key={c.id}><td>{c.email}</td><td><select aria-label={`Тариф клиента ${c.email}`} value={c.plan} disabled={!!busy} onChange={e => { const plan = e.target.value as PlanId; void run(`c${c.id}`, async () => { await api.admin.post('client-plan', { id: c.id, plan }); q.reload(); }, `Тариф изменён на ${PLANS[plan].name}`); }}>{Object.values(PLANS).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td><td className="r">{c.used} из {PLANS[c.plan].pages}</td><td className="r">{c.products} из {PLANS[c.plan].products}</td><td className="r">{c.runs}</td><td className="muted nw">{when(c.lastAt)}</td></tr>)}</tbody></table></div>)}<p className="muted foot-note">Оплаты на сайте пока нет, поэтому тариф меняете вы.</p></div>;
}
