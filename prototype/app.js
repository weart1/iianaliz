{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const num = (n, d=0) => n.toLocaleString('ru-RU', {minimumFractionDigits:d, maximumFractionDigits:d});
const pct = (n, d=1) => num(n, d) + '%';
const P = DEMO.project;
const MARK = `<svg class="mark" viewBox="0 0 28 28" aria-hidden="true"><rect width="28" height="28" rx="8" fill="#29a5db"/><path d="M8 19v-5M14 19V9M20 19v-7" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/></svg>`;
const BOT = `<svg class="helper" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="2" width="22" height="20" rx="8" fill="#0e6f9f"/><rect x="4" y="8" width="16" height="8" rx="4" fill="#dff3fd"/><circle cx="9" cy="12" r="1.7" fill="#06354c"/><circle cx="15" cy="12" r="1.7" fill="#06354c"/></svg>`;

/* ---------- Структура меню ---------- */
const CLIENT = [
  ['home','Главная','home'],
  ['analyses','Анализы','inbox',1],
  ['projects','Проекты','tag',0,[['sources','Источники данных'],['voice','Голос клиента'],['competitors','Конкуренты']]],
  ['audience','Аудитория','user'],
  ['funnel','Воронка','gauge'],
  ['ideas','Гипотезы','bulb',DEMO.ideas.length],
  ['briefs','Задания','file'],
  ['market','Рынок','globe'],
  ['tests','Тесты','flask'],
  ['analytics','Аналитика','chart',0,[['reports','Отчёты'],['forecasts','Прогнозы']]],
  ['','Подключения'],
  ['claude-code','Claude Code','terminal'],
  ['store','Магазин и сайт','store']
];
const ADMIN = [
  ['a-home','Обзор','home'],
  ['a-clients','Клиенты','users'],
  ['a-runs','Анализы','inbox'],
  ['a-quality','Качество','shield'],
  ['a-training','Дообучение','cap',0,[['a-exam','Экзамен'],['a-versions','Версии']]],
  ['a-knowledge','База знаний','book'],
  ['a-prompts','Инструкции ИИ','scroll'],
  ['a-costs','Расходы','coins'],
  ['a-plans','Тарифы и оплаты','card'],
  ['','Контроль'],
  ['a-consents','Согласия','check'],
  ['a-connections','Подключения','plug'],
  ['a-flags','Функции','toggle'],
  ['a-team','Команда','user'],
  ['a-log','Журнал','history']
];
const OPTIONS = [
  ['options-general','Общие','store'],['options-plan','Тариф','receipt'],['options-billing','Оплата','card'],
  ['options-users','Пользователи','users'],['options-privacy','Данные и согласия','lock'],
  ['options-language','Языки и рынки','globe'],['options-connections','Подключения','plug'],
  ['options-notify','Уведомления','bell']
];
const flat = l => l.flatMap(r => r[0] ? [[r[0],r[1],r[2]], ...(r[4]||[]).map(s => [s[0],s[1],r[2],r[0]])] : []);
const ALL = [...flat(CLIENT), ...flat(ADMIN), ...OPTIONS];
let collapsed = false, days = 28, tab = 'wait', chat = [];

/* ---------- Общие куски ---------- */
const btn = (t, attr='', cls='') => `<button class="btn ${cls}" ${attr}>${t}</button>`;
const link = (t, to, cls='') => `<a class="btn ${cls}" href="#${to}">${t}</a>`;
const tagOf = k => `<span class="pill ${k==='Факт'?'blue':k==='Гипотеза'?'warn':''}">${k}</span>`;
const table = (heads, rows) => `<div class="tw"><table><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const page = (title, body, tools='') => `<div class="tools">${tools}</div><div class="wrap"><h1 class="page-title">${title}</h1>${body}</div>`;
const note = `<p class="demo">Данные демонстрационные.</p>`;

const ART = {
  site: `<svg viewBox="0 0 324 158" preserveAspectRatio="xMidYMid slice"><rect x="42" y="30" width="190" height="150" rx="12" fill="#fff" stroke="#dcdcdc"/><circle cx="56" cy="43" r="3" fill="#d0d0d0"/><circle cx="66" cy="43" r="3" fill="#d0d0d0"/><rect x="56" y="58" width="92" height="11" rx="5" fill="#101010"/><rect x="56" y="76" width="66" height="7" rx="3.5" fill="#cfcfcf"/><rect x="56" y="96" width="50" height="17" rx="8.5" fill="#29a5db"/><rect x="160" y="58" width="58" height="72" rx="10" fill="#dff3fd"/><path d="M174 112q15-46 30 0z" fill="#7fd0f5"/><g transform="translate(204 88)"><rect width="78" height="46" rx="14" fill="#101010"/><path d="M20 23h38M46 13l12 10-12 10" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`,
  market: `<svg viewBox="0 0 324 158" preserveAspectRatio="xMidYMid slice"><circle cx="162" cy="96" r="68" fill="#dff3fd"/><g fill="none" stroke="#7fd0f5" stroke-width="1.6"><circle cx="162" cy="96" r="68"/><ellipse cx="162" cy="96" rx="30" ry="68"/><path d="M94 96h136M104 62h116M104 130h116"/></g><g font-size="12" font-weight="500" fill="#101010"><g transform="translate(38 34)"><rect width="78" height="28" rx="14" fill="#fff" stroke="#dcdcdc"/><text x="39" y="18" text-anchor="middle">Страна</text></g><g transform="translate(212 50)"><rect width="66" height="28" rx="14" fill="#fff" stroke="#dcdcdc"/><text x="33" y="18" text-anchor="middle">Язык</text></g><g transform="translate(62 104)"><rect width="66" height="28" rx="14" fill="#101010"/><text x="33" y="18" text-anchor="middle" fill="#fff">Доход</text></g></g></svg>`,
  code: `<svg viewBox="0 0 324 158" preserveAspectRatio="xMidYMid slice"><rect x="46" y="34" width="232" height="140" rx="14" fill="#101010"/><g font-family="ui-monospace,Menlo,monospace" font-size="12"><text x="64" y="62" fill="#7fd0f5">get_build_brief</text><text x="64" y="84" fill="#a3a3a3">рынок, боли, зацепы</text><text x="64" y="106" fill="#a3a3a3">структура страницы</text><text x="64" y="132" fill="#fff">submit_for_review</text></g><circle cx="252" cy="58" r="13" fill="#29a5db"/><path d="M246 58l4.500 4.500 8-9" stroke="#fff" stroke-width="2.600" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  hero: `<svg viewBox="0 0 460 304" preserveAspectRatio="xMidYMid slice"><circle cx="330" cy="70" r="104" fill="#dff3fd"/><g transform="rotate(-9 150 210)"><rect x="60" y="150" width="190" height="180" rx="18" fill="#fff" stroke="#dedede"/><rect x="80" y="172" width="86" height="11" rx="5" fill="#101010"/><rect x="80" y="192" width="128" height="7" rx="3.5" fill="#d4d4d4"/><path d="M80 262l34-22 30 12 46-38" stroke="#29a5db" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g><rect x="222" y="62" width="180" height="180" rx="20" fill="#fff" fill-opacity=".93" stroke="#e2e2e2"/><rect x="228" y="68" width="168" height="168" rx="15" fill="none" stroke="#bdbdbd" stroke-dasharray="5 4"/><path d="M312 145v14M305 152h14" stroke="#101010" stroke-width="2.200" stroke-linecap="round"/></svg>`
};

/* Пустой раздел в том же виде, что первый экран «Проектов» */
const empty = (title, head, text, act, side) => page(title, `<section class="card hero"><div class="txt"><h2>${head}</h2><p class="muted">${text}</p><div class="actions">${act}</div></div><div class="pic">${ART.hero}</div></section>${side||''}`);

/* ---------- Экраны ---------- */
const load = () => P.price / P.income * 100;
const marketRows = () => DEMO.market.map(([i,k,v,t,src]) => `<div class="item">${ic(i)}<span><b class="h3" style="font-size:14.5px">${k}</b><small>${v ?? `Подписка ${P.price} ${P.currency} в месяц, это ${pct(load())} дохода сегмента (${num(P.income)} ${P.currency})`}</small><small>${src}</small></span><span class="end">${tagOf(t)}</span></div>`).join('');

const V = {
  home: () => `<div class="top"><span class="dot"></span><span style="font-size:15px">Данные не подключены</span>${link('Подключить сайт','store','primary')}<span class="right">Вопросы? <a href="#home" data-chat>Спросить помощника</a></span></div>
    <div class="wrap"><h1 class="hello">Добро пожаловать<br>Настроим <u>${P.name}</u></h1>
    <form class="card ask" data-ask><input id="ask" aria-label="Вопрос помощнику" placeholder="С чего начать?" autocomplete="off"><div class="row">${BOT}<button type="button" class="ghost" data-chat>${ic('history')}История</button><span class="sep"></span><a class="ghost" href="#sources" aria-label="Добавить источник">${ic('plus')}</a><button class="ghost" aria-label="Отправить">${ic('send')}</button></div></form>
    <h2 class="h3">Начните с трёх шагов</h2><div class="cards3">${[
      ['store','site','Подключите сайт или магазин','Достаточно ссылки. Shopify и рекламу можно добавить позже.'],
      ['market','market','Уточните рынок','Страна, язык, аудитория и доход задают весь дальнейший анализ.'],
      ['claude-code','code','Подключите Claude Code','Он заберёт готовое задание и соберёт страницу у вас.']
    ].map(([to,a,h,d]) => `<a class="card" href="#${to}"><span class="pic">${ART[a]}</span><span class="h3">${h}</span><span class="d">${d}</span></a>`).join('')}</div></div>`,

  projects: () => page('Проекты', `<section class="card hero"><div class="txt"><h2>Добавьте первый проект</h2><p class="muted">Вставьте ссылку на сайт, и платформа разберёт продукт, аудиторию и рынок</p><div class="actions">${link('Добавить проект','store','primary')}${link('Импорт данных','sources')}</div></div><div class="pic">${ART.hero}</div></section>
    <div class="cols"><section class="card pad" style="overflow:hidden"><h2>Что вы анализируете</h2><p class="muted" style="margin-top:12px">От типа бизнеса зависят воронка, метрики и вопросы к данным.</p><div class="tiles">${[['store','Интернет-магазин'],['wallet','Подписка'],['cap','Обучение'],['users','Услуги'],['panel','Приложение']].map(([i,t]) => `<button data-toast="Тип бизнеса: ${t}"><span>${ic(i)}</span><span class="l">${t}${ic('arrow')}</span></button>`).join('')}</div></section>
    <div class="stack"><section class="card"><h3>Готовый пример</h3><p>Посмотрите полный разбор магазина кофе</p>${link('Открыть анализ','analyses')}</section><section class="card"><h3>Сборка страниц</h3><p>Лендинг, квиз или онбординг соберёт Claude Code</p>${link('Подключить','claude-code')}</section></div></div>`,
    btn(ic('eye')+'Смотреть как клиент','data-toast="Вы уже смотрите кабинет клиента"','white')+btn(ic('more'),'aria-label="Ещё" data-find','white icon')),

  analyses: () => `<div class="wrap narrow"><div class="shop"><span class="avatar lg">${P.short}</span><h1>Пример анализа</h1><span class="btn white"><span class="dot grey"></span>Готов, 11 из 11 этапов</span></div>
    <section class="card health"><div class="head"><span>${ic('bulb')}С чего начать</span><a href="#ideas">Все гипотезы</a></div><div class="list">${DEMO.ideas.slice(0,2).map(r => `<a class="item" href="#ideas">${ic('todo')}<span>${r[0]}</span>${ic('right')}</a>`).join('')}</div></section>
    <div class="sect"><h2 class="h3">Профиль рынка</h2><p>У каждого вывода видно источник и степень уверенности</p></div><section class="card list-card">${marketRows()}</section>
    <div class="sect"><h2 class="h3">Боли и зацепы</h2><p>Собраны из отзывов и обращений покупателей</p></div><section class="card list-card">${[['Кофе выдыхается раньше, чем заканчивается пачка','Зацеп: обжарка в день отправки','Факт'],['Боятся забыть отменить подписку','Зацеп: пауза в один клик','Факт'],['Не понимают, какой вкус выбрать','Зацеп: подбор по двум вопросам','Вывод']].map(r => `<div class="item"><span>${r[0]}<small>${r[1]}</small></span><span class="end">${tagOf(r[2])}</span></div>`).join('')}</section>${note}</div>`,

  market: () => `<div class="wrap narrow"><h1 class="page-title" style="padding-top:64px">Рынок</h1><section class="card list-card">${marketRows()}</section>${note}</div>`,

  ideas: () => page('Гипотезы', `<section class="card" style="overflow:hidden">${table(['Что изменить','Где','Вероятность роста','Уверенность',''], DEMO.ideas.map(r => [`<b style="font-weight:500">${r[0]}</b>`, r[1], pct(r[2],0), `<span class="pill ${r[3]==='Высокая'?'blue':''}">${r[3]}</span>`, `<div class="acts">${btn('В задание',`data-toast="Добавлено в задание для Claude Code"`)}</div>`]))}</section><p class="demo">Вероятность показывает шанс, что изменение даст рост в тесте. Данные демонстрационные.</p>`, link('Открыть задания','briefs','white')),

  analytics: () => {
    const cur = DEMO.days.slice(56-days), prev = DEMO.days.slice(56-days*2, 56-days);
    const sum = (a,k) => a.reduce((s,d) => s+d[k], 0), v = sum(cur,'visits'), o = sum(cur,'orders'), pv = sum(prev,'visits'), po = sum(prev,'orders');
    const spark = k => { const a = cur.map(d => k(d)), lo = Math.min(...a), hi = Math.max(...a); return `<svg viewBox="0 0 104 26" preserveAspectRatio="none" aria-hidden="true"><polyline points="${a.map((y,i) => `${(i/(a.length-1)*104).toFixed(1)},${(23-(y-lo)/(hi-lo||1)*20).toFixed(1)}`).join(' ')}" fill="none" stroke="#29a5db" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`; };
    const m = [['Визиты',num(v),spark(d=>d.visits)],['Заказы',num(o),spark(d=>d.orders)],['Конверсия в заказ',pct(o/v*100,2),spark(d=>d.orders/d.visits)],['Гипотез в работе',num(DEMO.ideas.length),'']];
    const rows = [...DEMO.steps.map(([n,k]) => [n, Math.round(v*k)]), ['Заказ', o]];
    return `<div class="bar"><h1>${ic('chart')}Аналитика</h1><span class="muted" style="font-size:15px">Демонстрационные данные</span><div class="right">${btn(ic('more'),'aria-label="Поиск раздела" data-find','white icon')}${link('Новый отчёт','reports','primary')}</div></div>
      <div class="chips"><label class="btn">${ic('cal')}<select id="days" aria-label="Период">${[7,14,28].map(n => `<option value="${n}" ${n===days?'selected':''}>${n} дней</option>`).join('')}</select></label><span class="btn">${ic('calsync')}С прошлым периодом</span></div>
      <div class="metrics">${m.map(r => `<div><span class="label">${r[0]}</span><div class="v"><b>${r[1]}</b>${r[2]}</div></div>`).join('')}</div>
      <div class="board"><section><h2 class="label" style="font-weight:400;letter-spacing:0">Конверсия в заказ по дням</h2><span class="big">${pct(o/v*100,2)}</span><svg class="chart" id="chart" role="img" aria-label="Конверсия по дням: ${pct(o/v*100,2)} против ${pct(po/pv*100,2)} в прошлом периоде"></svg><div class="legend"><span><i></i>Этот период</span><span><i class="p"></i>Прошлый период</span></div></section>
      <section><h2 class="label" style="font-weight:400;letter-spacing:0;margin-bottom:22px">Воронка</h2><div class="rows">${rows.map(r => `<a href="#funnel"><span class="n">${r[0]}</span><b>${num(r[1])}</b><span class="s">${pct(r[1]/v*100)}</span></a>`).join('')}</div></section></div>`;
  },

  'claude-code': () => `<div class="wrap narrow"><h1 class="page-title" style="padding-top:64px">Claude Code</h1>
    <section class="card pad"><h2>Подключение за одну команду</h2><p class="muted" style="margin:10px 0 18px">Платформа не создаёт страницы сама. Claude Code забирает задание, собирает страницу в вашем проекте и отправляет её на проверку.</p><pre id="cmd">claude mcp add --transport http marketing https://mcp.example.com/mcp</pre><div style="margin-top:14px">${btn(ic('copy')+'Скопировать','data-copy','primary')}</div></section>
    <div class="sect"><h2 class="h3">Что можно попросить</h2></div><section class="card list-card">${[['build_landing','Собрать лендинг по заданию'],['build_quiz','Собрать квиз'],['build_onboarding','Собрать онбординг'],['fix_review_issues','Исправить замечания проверки']].map(r => `<div class="item">${ic('terminal')}<span>${r[1]}<small>/mcp__marketing__${r[0]}</small></span></div>`).join('')}</section>
    <div class="sect"><h2 class="h3">Доступ</h2></div><section class="card list-card">${[['read','Читать анализ и задания',1],['review','Отправлять страницы на проверку',1],['test','Создавать тесты',0]].map(r => `<label class="item"><span>${r[1]}</span><input class="switch" type="checkbox" id="mcp-${r[0]}" ${r[2]?'checked':''}></label>`).join('')}</section><p class="demo">Адрес сервера в команде условный: он появится после запуска платформы.</p></div>`,

  'options-general': () => `<div class="wrap narrow"><div class="shop"><span class="avatar lg">${P.short}</span><h1>${P.name}</h1><span class="btn white"><span class="dot grey"></span>Собираем данные</span></div>
    <section class="card health"><div class="head"><span>${ic('lock')}2 шага до полного анализа</span><a href="#analyses">Что откроется</a></div><div class="list"><a class="item" href="#options-language">${ic('todo')}<span>Указать страну и язык</span>${ic('right')}</a><a class="item" href="#store">${ic('todo')}<span>Подключить сайт</span>${ic('right')}</a></div></section>
    <div class="sect"><h2 class="h3">О бизнесе</h2><p>Эти сведения используются в каждом анализе</p></div><section class="card list-card"><a class="item" href="#market">${ic('globe')}<span>Польша<small>Польский язык, цены в ${P.currency}</small></span>${ic('right')}</a></section>
    <div class="sect"><h2 class="h3">Контакты проекта</h2></div><section class="card list-card"><div class="item">${ic('store')}<span>${P.name}<small>${P.site}</small></span></div><a class="item" href="#options-users">${ic('users')}<span>Пользователи<small>1 владелец</small></span>${ic('right')}</a></section></div>`,

  'options-privacy': () => `<div class="wrap narrow"><h1 class="page-title" style="padding-top:64px">Данные и согласия</h1><section class="card list-card">${[['learn','Использовать результаты тестов для дообучения','Обезличенно. Выключено, пока вы не разрешите'],['reviews','Анализировать отзывы покупателей','Имена и контакты удаляются до анализа']].map((r,i) => `<label class="item"><span>${r[1]}<small>${r[2]}</small></span><input class="switch" type="checkbox" id="priv-${r[0]}" ${i?'checked':''}></label>`).join('')}</section></div>`,

  /* ---------- Админка ---------- */
  'a-home': () => { const w = DEMO.examples.filter(e => e.s==='wait').length; return `<div class="bar"><h1>${ic('home')}Обзор</h1><span class="muted" style="font-size:15px">Демонстрационные данные</span><div class="right">${link('Проверить примеры','a-training','primary')}</div></div>
    <div class="metrics">${[['Активные клиенты','24'],['Анализов за 7 дней','61'],['Примеров на проверке',num(w)],['Расход на анализ','$1,84']].map(r => `<div><span class="label">${r[0]}</span><div class="v"><b>${r[1]}</b></div></div>`).join('')}</div>
    <div class="board"><section><h2 class="label" style="font-weight:400;letter-spacing:0;margin-bottom:22px">Требует внимания</h2><div class="rows">${[['a-training','Примеры ждут решения',w],['a-exam','Результат экзамена готов',1],['a-consents','Клиенты без согласия',7]].map(r => `<a href="#${r[0]}"><span class="n">${r[1]}</span><b>${r[2]}</b></a>`).join('')}</div></section><section><h2 class="label" style="font-weight:400;letter-spacing:0;margin-bottom:22px">Анализы сегодня</h2><div class="rows">${[['Готовы',8],['В работе',2],['С ошибкой',1]].map(r => `<a href="#a-runs"><span class="n">${r[0]}</span><b>${r[1]}</b></a>`).join('')}</div></section></div>`; },

  'a-training': () => { const n = s => DEMO.examples.filter(e => e.s===s).length, rows = DEMO.examples.filter(e => e.s===tab);
    return page('Дообучение', `<section class="card" style="overflow:hidden"><div class="tabs">${[['wait','Ждут решения'],['yes','Приняты'],['no','Отклонены']].map(([k,t]) => `<button data-tab="${k}" aria-pressed="${k===tab}">${t} ${n(k)}</button>`).join('')}</div>${rows.length ? table(['Пример','Источник','Согласие','Эксперт 1','Эксперт 2',''], rows.map(e => { const good = e.ok && e.a==='Верно' && e.b==='Верно';
      return [`<b style="font-weight:500">${e.t}</b>`, e.src, `<span class="pill ${e.ok?'blue':'warn'}">${e.ok?'Есть':'Нет'}</span>`, e.a, e.b, `<div class="acts">${e.s==='wait' ? btn('Принять',`data-ex="${e.id}" data-to="yes" ${good?'':`disabled title="${e.ok?'Эксперты не согласны':'Нет согласия клиента'}"`}`,'primary')+btn('Отклонить',`data-ex="${e.id}" data-to="no"`) : btn('Вернуть',`data-ex="${e.id}" data-to="wait"`)}</div>`]; })) : '<p class="pad muted">Здесь пока пусто.</p>'}</section><p class="demo">Принять можно только пример с согласием клиента и одинаковой оценкой двух экспертов. Данные демонстрационные.</p>`, link('Экзамен','a-exam','white')); },

  'a-exam': () => { const {tasks, rows} = DEMO.exam, er = p => 196*Math.sqrt(p/100*(1-p/100)/tasks), d = rows[1][2]-rows[0][2], de = Math.hypot(er(rows[0][2]), er(rows[1][2])), win = d > de;
    return `<div class="wrap narrow"><h1 class="page-title" style="padding-top:64px">Экзамен</h1><section class="card pad"><h2>${win ? 'Кандидата можно выпускать' : 'Кандидата выпускать рано'}</h2><p class="muted" style="margin-top:10px">Разница ${d} пунктов при погрешности ±${num(de)}. ${win ? 'Она больше погрешности.' : 'Она может быть случайной, нужно больше задач.'}</p><div class="cmp">${rows.map(r => `<div>${r[0]}<br><span class="muted">${r[1]}</span></div><div class="t"><span style="width:${r[2]}%"></span></div><div><b style="font-weight:500">${r[2]}%</b> ±${num(er(r[2]))}</div>`).join('')}</div><div style="margin-top:24px">${btn('Выпустить версию 13', win?'':'disabled','primary')}</div></section><p class="demo">${tasks} закрытых задач, их нет в обучении. Данные демонстрационные.</p></div>`; },

  'a-versions': () => page('Версии', `<section class="card" style="overflow:hidden">${table(['Версия','Состояние','Экзамен','Примеров',''], [['<b style="font-weight:500">13</b>','<span class="pill">Кандидат</span>','76%','148',link('Экзамен','a-exam')],['<b style="font-weight:500">12</b>','<span class="pill blue">У клиентов</span>','71%','131',''],['<b style="font-weight:500">11</b>','<span class="pill">Архив</span>','69%','118',btn('Откатить','data-toast="В прототипе откат не выполняется"')]])}</section>${note}`)
};

/* Разделы, которым на этом шаге нужен только каркас */
const TODO = {
  sources:['Соберите данные в одном месте','Сайт, Shopify, Instagram, отзывы и файлы. Платформа только читает данные.','Подключить сайт','store'],
  voice:['Услышьте своих покупателей','Отзывы и обращения превратятся в список болей, страхов и желаний с цитатами.','Добавить отзывы','sources'],
  competitors:['Сравните себя с рынком','До пяти конкурентов: предложения, цены, обещания и слабые места.','Уточнить рынок','market'],
  audience:['Узнайте, кто покупает','Сегменты строятся по поведению и словам клиентов, а не по догадкам.','Посмотреть пример','analyses'],
  funnel:['Найдите, где теряются деньги','Каждый шаг от визита до повторной покупки с потерями и причинами.','Открыть аналитику','analytics'],
  briefs:['Задание для Claude Code','Боли, зацепы, структура и требования к странице в одном документе.','Подключить Claude Code','claude-code'],
  tests:['Проверьте гипотезу на деле','Тест покажет, сработало ли изменение, и уточнит следующие прогнозы.','Выбрать гипотезу','ideas'],
  reports:['Соберите свой отчёт','Нужные метрики, период и сравнение для команды или клиента.','Открыть аналитику','analytics'],
  forecasts:['Сверьте прогноз с результатом','Здесь видно, как часто прогнозы платформы сбываются.','Смотреть гипотезы','ideas'],
  store:['Подключите сайт или магазин','Для первого анализа хватит ссылки. Доступ к Shopify можно отозвать в любой момент.','Смотреть пример анализа','analyses']
};
for (const k in TODO) V[k] = () => { const [h,t,b,to] = TODO[k]; return empty(ALL.find(a => a[0]===k)[1], h, t, link(b,to,'primary')); };
for (const a of ALL) V[a[0]] ??= () => { const adm = a[0].startsWith('a-'); return empty(a[1], 'Раздел в плане', 'Каркас готов. Содержание появится при разработке по техническому заданию.', adm ? link('К обзору','a-home','primary') : link('К общим настройкам','options-general','primary')); };

/* ---------- Каркас ---------- */
const here = () => { const h = location.hash.slice(1); return V[h] ? h : 'home'; };
function side(id) {
  const adm = id.startsWith('a-'), opt = id.startsWith('options'), list = adm ? ADMIN : CLIENT;
  $('side').innerHTML = `<div class="brand"><a href="#${adm?'a-home':'home'}" aria-label="На главную">${MARK}</a><button data-fold aria-label="${collapsed?'Развернуть':'Свернуть'} меню">${ic('panel')}</button></div>
    <button class="search" data-find aria-label="Поиск">${ic('search')}<span class="t">Поиск</span><kbd>⌘K</kbd></button>
    <nav class="nav" aria-label="Разделы">${list.map(([k,t,i,c,subs]) => { if (!k) return `<div class="group">${t}${ic('right')}</div>`;
      const open = subs && (k===id || subs.some(s => s[0]===id));
      return `<a href="#${k}" title="${t}" ${k===id?'aria-current="page"':''}>${ic(i)}<span class="t">${t}</span>${c?`<span class="count">${c}</span>`:''}</a>` + (open ? subs.map(s => `<a class="sub" href="#${s[0]}" ${s[0]===id?'aria-current="page"':''}>${s[1]}</a>`).join('') : ''); }).join('')}</nav>
    <div class="foot">${adm?'':`<a class="foot-link" href="#options-general" title="Настройки">${ic('settings')}<span class="t">Настройки</span></a>`}
    <div class="foot-row"><button class="foot-link" data-menu aria-haspopup="true" aria-label="Сменить кабинет"><span class="avatar ${adm?'blue':''}">${adm?'АД':P.short}</span><span class="t">${adm?'Админка':P.name}</span></button><button class="bell" aria-label="Уведомления" data-toast="Новых уведомлений нет">${ic('bell')}</button></div>
    ${adm?'':`<div class="trial">Пробный период<button data-go="options-plan">Выбрать тариф</button></div>`}</div>
    <div class="menu" id="menu" hidden><a href="#home"><span class="avatar">${P.short}</span>${P.name}${adm?'':ic('check')}</a><a href="#a-home"><span class="avatar blue">АД</span>Админка${adm?ic('check'):''}</a></div>`;
  $('subnav').hidden = !opt;
  if (opt) $('subnav').innerHTML = `<a class="back" href="#home">${ic('left')}Настройки</a><label class="field">${ic('search')}<input id="optq" placeholder="Поиск настроек" aria-label="Поиск настроек"></label><div class="who"><span>${P.name}<small>${P.site}</small></span><span class="avatar lg">${P.short}</span></div><nav class="nav" style="margin-top:0" aria-label="Настройки">${OPTIONS.map(([k,t,i]) => `<a href="#${k}" ${k===id?'aria-current="page"':''}>${ic(i)}<span>${t}</span></a>`).join('')}</nav>`;
  $('app').className = 'app' + (opt ? ' rail with-sub' : collapsed ? ' rail' : '');
}
function chart() {
  const el = $('chart'); if (!el) return;
  const W = el.clientWidth, H = 270, L = 48, B = 28, cur = DEMO.days.slice(56-days), prev = DEMO.days.slice(56-days*2, 56-days), r = d => d.orders/d.visits*100;
  const top = Math.ceil(Math.max(...cur.map(r), ...prev.map(r))), x = i => L + i/(days-1)*(W-L-8), y = v => 8 + (1-v/top)*(H-B-8), line = a => a.map((d,i) => `${x(i).toFixed(1)},${y(r(d)).toFixed(1)}`).join(' ');
  const marks = W < 460 ? [0, days-1] : [0, Math.round((days-1)/3), Math.round((days-1)*2/3), days-1];
  el.innerHTML = Array.from({length:top+1}, (_,v) => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="#ececec"/><text x="${L-12}" y="${y(v)+4}" text-anchor="end">${v}%</text>`).join('')
    + marks.map(i => `<text x="${x(i)}" y="${H-4}" text-anchor="${i===0?'start':i===days-1?'end':'middle'}">День ${i+1}</text>`).join('')
    + `<polyline points="${line(prev)}" fill="none" stroke="#94cce6" stroke-width="2" stroke-dasharray="3 4"/><polyline points="${line(cur)}" fill="none" stroke="#29a5db" stroke-width="2.500" stroke-linejoin="round"/>`;
}
function draw(keep) {
  const id = here(), y = $('view').scrollTop;
  side(id); $('view').innerHTML = V[id](); $('view').scrollTop = keep ? y : 0;
  $('mtitle').textContent = ALL.find(a => a[0]===id)[1];
  $('app').classList.remove('menu-open');
  const dock = id !== 'home' && $('panel').hidden; $('dock').hidden = $('fade').hidden = !dock;
  chart();
}

/* ---------- Помощник ---------- */
function reply(q) {
  const s = q.toLowerCase(), best = DEMO.ideas[0];
  if (/цен|доход|плат|дорог/.test(s)) return ['Факт', `Подписка занимает ${pct(load())} месячного дохода сегмента.`, 'Цена на сайте и доход сегмента'];
  if (/ца|аудитор|кто/.test(s)) return ['Вывод', DEMO.market[3][2] + '.', DEMO.market[3][4]];
  if (/рели|культ|праздн/.test(s)) return ['Гипотеза', DEMO.market[5][2] + '.', DEMO.market[5][4]];
  return ['Гипотеза', `Начните так: «${best[0]}». Вероятность роста ${best[2]}%.`, 'Раздел «Гипотезы»'];
}
function panel(open) {
  $('panel').hidden = !open;
  if (open) { $('panel').innerHTML = `<header>${BOT}Помощник<button class="ghost" data-close aria-label="Закрыть">${ic('x')}</button></header><div class="body" id="body" aria-live="polite">${chat.length ? chat.map(m => m.q ? `<div class="msg me">${esc(m.q)}</div>` : `<div class="fact">${tagOf(m.a[0])}<p>${m.a[1]}</p><p class="muted">${m.a[2]}</p></div>`).join('') : '<p class="muted">Спросите про аудиторию, цену или с чего начать. В прототипе ответы заготовлены заранее.</p>'}</div><form data-ask><input id="say" aria-label="Сообщение" placeholder="Напишите вопрос" autocomplete="off"><button class="btn primary icon" aria-label="Отправить">${ic('send')}</button></form>`; $('body').scrollTop = 1e6; $('say').focus(); }
  $('dock').hidden = $('fade').hidden = open || here()==='home';
  chart();
}
let timer; const toast = t => { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(timer); timer = setTimeout(() => $('toast').hidden = true, 2600); };
const results = () => { const s = $('q').value.trim().toLowerCase(), r = ALL.filter(a => a[1].toLowerCase().includes(s)); $('res').innerHTML = r.map(a => `<a href="#${a[0]}">${ic(a[2])}${a[1]}<span class="muted" style="margin-left:auto">${a[0].startsWith('a-')?'Админка':a[0].startsWith('options')?'Настройки':'Кабинет'}</span></a>`).join('') || '<p class="muted" style="padding:12px">Ничего не найдено</p>'; };
const find = () => { $('q').value = ''; results(); if (!$('find').open) $('find').showModal(); };

/* ---------- События ---------- */
$('burger').innerHTML = ic('menu');
$('burger').onclick = () => $('app').classList.toggle('menu-open');
$('dock').innerHTML = `<button data-chat>${BOT}Спросить помощника</button><a class="ghost" href="#sources" aria-label="Добавить источник">${ic('plus')}</a><span class="sep"></span><button class="ghost" data-chat aria-label="Открыть панель помощника">${ic('panelr')}</button>`;
document.addEventListener('click', e => {
  const t = e.target.closest('[data-fold],[data-find],[data-menu],[data-chat],[data-close],[data-toast],[data-go],[data-tab],[data-ex],[data-copy],a');
  const m = $('menu'); if (m && !t?.matches('[data-menu]')) m.hidden = true;
  if (e.target === $('find')) $('find').close();
  if ($('app').classList.contains('menu-open') && !e.target.closest('.side,.mobile')) { $('app').classList.remove('menu-open'); e.preventDefault(); return; }
  if (!t) return; const d = t.dataset;
  if ('fold' in d) { if (innerWidth <= 820) $('app').classList.remove('menu-open'); else { collapsed = !collapsed; draw(true); } }
  else if ('find' in d) find();
  else if ('menu' in d) m.hidden = !m.hidden;
  else if ('chat' in d) { e.preventDefault(); panel(true); }
  else if ('close' in d) panel(false);
  else if ('toast' in d) toast(d.toast);
  else if ('go' in d) location.hash = d.go;
  else if ('tab' in d) { tab = d.tab; draw(true); }
  else if ('ex' in d) { DEMO.examples.find(x => x.id === +d.ex).s = d.to; draw(true); toast({yes:'Пример принят',no:'Пример отклонён',wait:'Пример возвращён на проверку'}[d.to]); }
  else if ('copy' in d) navigator.clipboard.writeText($('cmd').textContent).then(() => toast('Команда скопирована'), () => toast('Скопируйте команду вручную'));
  else if (t.closest('#find')) $('find').close();
});
document.addEventListener('submit', e => { if (!('ask' in e.target.dataset)) return; e.preventDefault(); const i = e.target.querySelector('input'), q = i.value.trim(); if (!q) return; chat.push({q}, {a:reply(q)}); i.value = ''; panel(true); });
document.addEventListener('input', e => {
  if (e.target.id === 'q') results();
  if (e.target.id === 'days') { days = +e.target.value; draw(true); }
  if (e.target.id === 'optq') { const s = e.target.value.toLowerCase(); document.querySelectorAll('#subnav .nav a').forEach(a => a.hidden = !a.textContent.toLowerCase().includes(s)); }
});
document.addEventListener('keydown', e => { if ((e.metaKey||e.ctrlKey) && e.code==='KeyK') { e.preventDefault(); find(); } if (e.key==='Escape') { $('app').classList.remove('menu-open'); if ($('menu')) $('menu').hidden = true; } });
addEventListener('hashchange', () => draw());
const ro = new ResizeObserver(chart); ro.observe($('view'));
draw();
}
