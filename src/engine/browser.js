// Этот файл выполняется внутри проверяемой страницы. Он описывает блоки и элементы,
// временно применяет правки и умеет их отменить. Страница на сервере клиента не меняется.
window.__an = (() => {
  let seq = 0, undo = [];
  const byId = new Map(), ids = new WeakMap();
  const idOf = (el, p) => { if (!ids.has(el)) { const id = p + (++seq); ids.set(el, id); byId.set(id, el); } return ids.get(el); };
  const box = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  // Середина элемента обрезана родителем: так прячут соседние слайды карусели и хвосты встроенных демонстраций.
  const cut = (el, r) => {
    const x = r.left + r.width / 2, y = r.top + r.height / 2; if (getComputedStyle(el).position === 'fixed') return false;
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n); if (s.position === 'fixed') return false; if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = n.getBoundingClientRect(); if (s.overflowX !== 'visible' && (x < c.left || x > c.right) || ['hidden', 'clip'].includes(s.overflowY) && (y < c.top || y > c.bottom)) return true;
    }
    return false;
  };
  const shown = el => {
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.right <= 0 || r.left >= innerWidth || r.bottom + scrollY <= 0) return false;
    if (cut(el, r)) return false;
    return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : getComputedStyle(el).visibility !== 'hidden';
  };

  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = c => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = '#000'; canvas.fillStyle = c; canvas.fillRect(0, 0, 1, 1); const d = canvas.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const f = c.slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  // Картинки и подложки, которые лежат под текстом, но не являются его родителями. Цвет фона там не узнать, поэтому контраст не считаем.
  let covers = [];
  const findCovers = () => { covers = [...document.querySelectorAll('body *')].filter(e => { if (e.matches('img,video,canvas,iframe')) return shown(e); const s = getComputedStyle(e); return ['absolute', 'fixed'].includes(s.position) && (s.backgroundImage !== 'none' || rgba(s.backgroundColor)[3] > 0) && shown(e); }).map(e => [e, e.getBoundingClientRect()]); };
  const covered = el => { const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return covers.some(([e, c]) => x > c.left && x < c.right && y > c.top && y < c.bottom && !e.contains(el) && !el.contains(e)); };
  function colors(el) {
    const layers = []; let known = !covered(el);
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n); if (s.backgroundImage !== 'none') known = false;
      const c = rgba(s.backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] === 1) break;
    }
    let bg = [255, 255, 255, 1]; for (const c of layers.reverse()) bg = over(c, bg);
    const fg = over(rgba(getComputedStyle(el).webkitTextFillColor || getComputedStyle(el).color), bg);
    return { contrast: known ? Math.round(ratio(fg, bg) * 100) / 100 : null, color: hex(fg), bg: hex(bg) };
  }

  const ACTION = 'button,a[href],input[type=submit],input[type=button],[role=button]';
  const isButton = el => {
    if (!el.matches('a')) return true;
    // Карточка товара или отзыва целиком бывает ссылкой, но это не кнопка.
    if (clean(el.innerText).length > 70) return false;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.display !== 'inline' && r.height >= 28 && (rgba(s.backgroundColor)[3] > .1 || parseFloat(s.borderTopWidth) > 0 || s.backgroundImage !== 'none');
  };

  // Меню, шапка и подвал. Бывает, что в <header> лежит весь первый экран с заголовком и кнопкой: это уже не меню.
  const inNav = el => {
    for (let n = el.parentElement; n; n = n.parentElement) if (n.matches('footer') || n.matches('nav,header') && !n.querySelector('h1') && n.offsetHeight < innerHeight * .5) return true;
    return false;
  };
  // Вкладки, переключатели и кнопки внутри примеров кода это не призывы к действию.
  const control = el => el.matches('[role=tab],[role=switch],[role=menuitem],[aria-haspopup]') || !!el.closest('[role=tablist],[role=menu],[role=toolbar],pre,code');
  // Текст, который видит человек: подпись для программ чтения с экрана у кнопки-значка не считается.
  const visible = el => {
    const w = document.createTreeWalker(el, 4), out = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) { const p = n.parentElement, r = p.getBoundingClientRect(), s = getComputedStyle(p); if (clean(n.data) && r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.clip === 'auto' && !/inset\((50|100)%/.test(s.clipPath) && parseFloat(s.fontSize) > 1 && parseFloat(s.textIndent) > -100) out.push([p, n.data]); }
    return out;
  };
  const seen = el => el.matches('input') ? clean(el.value) : clean(visible(el).map(v => v[1]).join(''));
  // Заголовок часто написан дважды: для глаз и для программ чтения с экрана. Берём то, что видно.
  const said = el => { const all = clean(el.innerText), eye = seen(el), n = s => s.replace(/\s/g, '').length; return n(eye) && n(eye) < n(all) * .9 ? clean(visible(el).map(v => v[1]).join(' ')) : all; };
  // Чей это цвет: у кнопки <a><span>Купить</span></a> текст красит span, а не сама кнопка. Берём элемент, где больше всего букв.
  const ink = el => { const sum = new Map(); if (!el.matches('input,select,textarea,img')) for (const [p, t] of visible(el)) sum.set(p, (sum.get(p) || 0) + clean(t).length); return [...sum].sort((a, b) => b[1] - a[1])[0]?.[0] ?? el; };
  function blocks() {
    const out = [], H = document.documentElement.scrollHeight;
    const good = el => shown(el) && el.offsetHeight >= 48 && el.offsetWidth >= innerWidth * .6 && !['fixed', 'sticky'].includes(getComputedStyle(el).position);
    const walk = el => {
      const kids = [...el.children].filter(good);
      // Вглубь идём, только если снаружи не остаётся текста: иначе форма потеряет свой заголовок.
      if (kids.length === 1 && kids[0].offsetHeight > el.offsetHeight * .8 && clean(kids[0].innerText).length >= clean(el.innerText).length * .98) return walk(kids[0]);
      const cover = kids.reduce((s, k) => s + k.offsetHeight, 0);
      const split = kids.length > 1 && cover > el.offsetHeight * .7 && (el === document.body || el.matches('main') || el.offsetHeight > Math.max(innerHeight * 1.8, H * .5));
      if (split) kids.forEach(walk); else if (el !== document.body || !kids.length) out.push(el); else kids.forEach(k => out.push(k));
    };
    walk(document.body); return out.length ? out : [document.body];
  }

  function overlay() {
    for (const [px, py] of [[.5, .5], [.5, .7]]) {
      let el = document.elementFromPoint(innerWidth * px, innerHeight * py), hit = null;
      for (; el && el !== document.body; el = el.parentElement) if (getComputedStyle(el).position === 'fixed') hit = el;
      if (hit) { const r = hit.getBoundingClientRect(); if (r.width * r.height > innerWidth * innerHeight * .3) return hit; }
    }
    return null;
  }

  function scan() {
    findCovers(); const bl = blocks(), els = [], top = overlay();
    const blockOf = el => { const b = bl.find(b => b.contains(el)); return b ? idOf(b, 'b') : ''; };
    const add = (el, role) => {
      if (els.some(e => e.id === ids.get(el))) return;
      const s = getComputedStyle(el), t = ink(el), f = getComputedStyle(t), c = colors(t); let fixed = false; for (let n = el; n; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') { fixed = true; break; }
      const lab = el.labels && el.labels[0] ? clean(el.labels[0].textContent) : '';
      els.push({ id: idOf(el, 'e'), block: blockOf(el), tag: el.tagName.toLowerCase(), role, text: clean(role === 'input' ? lab || el.placeholder || el.getAttribute('aria-label') : role === 'image' ? el.alt : el.matches('input') ? el.value : el.matches('h1,h2,h3') ? said(el) : el.innerText).slice(0, 900),
        ...box(el), size: Math.round(parseFloat(f.fontSize) * 10) / 10, weight: +f.fontWeight || 400, contrast: c.contrast, color: c.color, bg: c.bg,
        filled: rgba(s.backgroundColor)[3] > .5 && colors(el).bg !== colors(el.parentElement || el).bg, type: el.type || '', name: el.name || el.id || '', required: !!el.required,
        form: el.closest('form') ? idOf(el.closest('form'), 'f') : '', nav: inNav(el), fixed });
    };
    document.querySelectorAll('h1,h2,h3').forEach(e => shown(e) && clean(e.innerText) && add(e, e.matches('h1') ? 'h1' : 'heading'));
    document.querySelectorAll(ACTION).forEach(e => shown(e) && isButton(e) && !control(e) && seen(e) && !/^skip to /i.test(seen(e)) && add(e, 'action'));
    document.querySelectorAll('input:not([type=hidden],[type=submit],[type=button]),select,textarea').forEach(e => shown(e) && add(e, 'input'));
    document.querySelectorAll('img').forEach(e => shown(e) && e.offsetWidth > 60 && add(e, 'image'));
    document.querySelectorAll('body *').forEach(e => {
      if (e.closest('script,style,svg,select,h1,h2,h3,pre,code') || !shown(e)) return;
      const a = e.closest(ACTION); if (a && isButton(a)) return;
      if (![...e.childNodes].some(n => n.nodeType === 3 && clean(n.data).length > 1)) return;
      if (getComputedStyle(e).display === 'inline' && e.parentElement && [...e.parentElement.childNodes].some(n => n.nodeType === 3 && clean(n.data).length > 1)) return;
      add(e, 'text');
    });
    const body = clean(document.body.innerText);
    return {
      w: innerWidth, h: document.documentElement.scrollHeight, view: innerHeight, title: clean(document.title), text: body.slice(0, 20000),
      blocks: bl.map(b => ({ id: idOf(b, 'b'), tag: b.tagName.toLowerCase(), ...box(b), text: clean(b.innerText).slice(0, 600), name: clean((b.querySelector('h1,h2,h3') || {}).innerText || b.getAttribute('aria-label') || ({ HEADER: 'Шапка', FOOTER: 'Подвал', NAV: 'Меню' })[b.tagName] || clean(b.innerText).split(/[.!?]/)[0]).slice(0, 60) })),
      els, overlay: top ? idOf(top, 'o') : null,
      progress: !!document.querySelector('progress,[role=progressbar]') || /(шаг|вопрос|step|question|pytanie|krok)\s*\d+\s*(из|of|\/|z)\s*\d+|(?<![\d/$€£.,])(?!24\s*\/\s*7)\d{1,2}\s*\/\s*\d{1,3}(?![\d/])/i.test(body)
    };
  }

  const keep = (el, k) => { const was = el.getAttribute(k); undo.push(() => was === null ? el.removeAttribute(k) : el.setAttribute(k, was)); };
  const css = (el, o) => { keep(el, 'style'); for (const k in o) el.style.setProperty(k, o[k], 'important'); };
  const html = el => { const live = [...el.childNodes]; undo.push(() => el.replaceChildren(...live)); };
  const accent = () => { const b = [...document.querySelectorAll(ACTION)].find(e => { const c = shown(e) && isButton(e) && rgba(getComputedStyle(e).backgroundColor); return c && c[3] > .5 && ratio(c, rgba(colors(e.parentElement || e).bg)) > 1.8; }); return b ? getComputedStyle(b) : null; };
  function make(o, at) {
    // Цвет берём у окружения: у самой кнопки текст часто белый и на фоне страницы пропадёт.
    const a = accent(), ink = getComputedStyle(o.where === 'start' ? at : at.parentElement || at).color, line = 'color-mix(in srgb, currentColor 22%, transparent)';
    const n = document.createElement('div'); n.textContent = o.value;
    const base = 'box-sizing:border-box;flex:0 0 100%;grid-column:1/-1;margin:14px 0;font-family:inherit;text-align:inherit;';
    if (o.type === 'button') { const like = o.like && byId.get(o.like), s = like ? getComputedStyle(like) : a; n.style.cssText = base + `display:block;width:max-content;max-width:100%;padding:15px 26px;font-size:17px;font-weight:600;line-height:1.2;border-radius:${s ? s.borderRadius : '10px'};background:${s ? s.backgroundColor : '#111'};color:${s ? s.color : '#fff'}`; }
    if (o.type === 'note') n.style.cssText = base + `font-size:15px;line-height:1.45;color:${ink};opacity:.86`;
    if (o.type === 'price') n.style.cssText = base + `font-size:21px;font-weight:600;line-height:1.3;color:${ink}`;
    if (o.type === 'placeholder') n.style.cssText = base + `padding:18px;border:2px dashed ${line};border-radius:12px;font-size:15px;line-height:1.45;color:${ink}`;
    if (o.type === 'progress') {
      const [now, all, text] = o.value.split('|'); n.textContent = ''; n.style.cssText = base + `font-size:14px;color:${ink}`;
      const t = document.createElement('div'); t.textContent = text; t.style.marginBottom = '8px';
      const bar = document.createElement('div'); bar.style.cssText = `height:8px;border-radius:8px;background:${line};overflow:hidden`;
      const fill = document.createElement('div'); fill.style.cssText = `height:100%;width:${now / all * 100}%;background:${a ? a.backgroundColor : 'currentColor'}`; bar.append(fill); n.append(t, bar);
    }
    return n;
  }
  // Поле вместе с его подписью и обёрткой, но без соседнего текста и других полей.
  const field = el => {
    if (!el.matches('input,select,textarea')) return el;
    const own = el.labels && el.labels[0] ? clean(el.labels[0].textContent).length : 0; let t = el;
    for (let p = el.parentElement; p && !p.matches('form,body,main,section'); p = p.parentElement) { if (p.querySelectorAll('input,select,textarea,button').length !== 1 || clean(p.textContent).length > own + 4) break; t = p; }
    return t;
  };
  // У всплывающего окна отмечаем саму карточку, а не затемнение во весь экран.
  const panel = el => {
    for (let n = el; ;) { const r = n.getBoundingClientRect(), kids = [...n.children].filter(shown); if (r.width * r.height < innerWidth * innerHeight * .9 || kids.length !== 1) return r.width * r.height < innerWidth * innerHeight * .9 ? n : el; n = kids[0]; }
  };
  function apply(ops) {
    const touched = [];
    for (const o of ops) {
      const el = byId.get(o.el); if (!el) continue;
      if (o.op === 'text') { if (el.matches('input')) { const was = el.value; undo.push(() => { el.value = was; }); el.value = o.value; } else { html(el); el.textContent = o.value; } touched.push(el); }
      if (o.op === 'hide') {
        css(field(el), { display: 'none' });
        const l = el.labels && el.labels[0]; if (l && !field(el).contains(l)) css(l, { display: 'none' });
      }
      if (o.op === 'style') { const t = ink(el); css(el, o.css); if (o.css.color && t !== el) css(t, { color: o.css.color }); touched.push(el); }
      if (o.op === 'list') { html(el); const ul = document.createElement('ul'); ul.style.cssText = 'margin:0;padding:0;list-style:none'; for (const t of o.items) { const li = document.createElement('li'); li.textContent = t; li.style.cssText = 'margin:0 0 10px;padding-left:22px;position:relative;list-style:none'; const m = document.createElement('span'); m.style.cssText = 'position:absolute;left:0;top:.55em;width:8px;height:8px;border-radius:50%;background:currentColor;opacity:.55'; li.prepend(m); ul.append(li); } el.replaceChildren(ul); touched.push(el); }
      if (o.op === 'insert') { const n = make(o, el); if (o.where === 'start') el.prepend(n); else field(el)[o.where](n); undo.push(() => n.remove()); touched.push(n); }
    }
    return touched.filter(shown).map(box);
  }
  return {
    scan, apply, box: id => { const e = byId.get(id); return e && shown(e) ? box(id[0] === 'o' ? panel(e) : field(e)) : null; },
    revert: () => { while (undo.length) undo.pop()(); },
    height: () => document.documentElement.scrollHeight,
    click: id => { const e = byId.get(id); if (e) (e.matches('input') && e.labels && e.labels[0] ? e.labels[0] : e).click(); },
    fill: (id, v) => { const e = byId.get(id); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); },
    // Варианты ответа: видимые кликабельные элементы похожего размера вне шапки и подвала.
    options: () => {
      const all = [...document.querySelectorAll('input[type=radio],input[type=checkbox],[role=radio],[role=option],button,[role=button],label,li[onclick],div[onclick]')]
        .map(e => e.matches('input') ? (e.labels && e.labels[0]) || e : e).filter((e, i, a) => a.indexOf(e) === i && shown(e) && !e.closest('nav,header,footer,[role=tablist]') && !a.some(x => x !== e && x.contains(e)));
      const next = /^(далее|дальше|продолжить|назад|следующ|понятно|next|continue|back|got it|начать|start|пропустить|skip|wstecz|dalej|rozpocznij)/i;
      const list = all.filter(e => clean(e.innerText) && !next.test(clean(e.innerText)));
      const best = list.map(e => list.filter(x => Math.abs(x.offsetHeight - e.offsetHeight) < 10 && Math.abs(x.offsetWidth - e.offsetWidth) < 60)).sort((a, b) => b.length - a.length)[0] || [];
      if (best.length > 1) for (const e of list) if (!best.includes(e) && e.parentElement === best[0].parentElement && e.tagName === best[0].tagName) best.push(e);
      best.sort((a, b) => list.indexOf(a) - list.indexOf(b));
      return best.length > 1 ? best.map(e => ({ id: idOf(e, 'e'), text: clean(e.innerText).slice(0, 120), ...box(e), ...(['aria-pressed', 'aria-selected', 'aria-checked'].some(a => e.getAttribute(a) === 'true') ? { on: true } : {}) })) : [];
    },
    // Кнопка вперёд. «Пропустить» берём, только если другой нет. Покупку, оплату и вход не нажимаем никогда.
    next: () => {
      const say = e => clean(e.innerText || e.value), no = /\b(buy|pay|order|trial|subscribe|checkout|purchase|cart|log ?in|sign ?(in|up)|google|apple|facebook|microsoft|linkedin|sso)\b|купить|оплат|заказать|подписаться|войти/i;
      const go = /^(далее|дальше|продолжить|следующ|начать|пройти|подобрать|узнать|показать|понятно|next|continue|start|begin|get started|got it|let[’']?s (go|start)|see (my|your|the)|show (me|my)|get my|view my|dalej|rozpocznij)/i, skip = /^(пропустить|skip|pomiń)/i;
      const all = [...document.querySelectorAll(ACTION)].filter(e => shown(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && !e.closest('nav') && !no.test(say(e))), main = all.filter(e => !e.closest('footer'));
      const e = main.find(e => go.test(say(e))) || all.find(e => go.test(say(e)) && e.closest('footer').offsetHeight < 260) || main.find(e => skip.test(say(e)));
      return e ? { id: idOf(e, 'e'), text: say(e) } : null;
    },
    // Можно ли что-то сделать на экране. Пока нельзя, это загрузка или анимация.
    ready: () => ({ act: window.__an.options().length > 1 || !!window.__an.next() || [...document.querySelectorAll('input:not([type=hidden]),textarea,select')].some(shown), text: clean(document.body.innerText).slice(0, 3000) }),
    // Цифры не считаем: счётчики и проценты меняются сами, экран при этом тот же.
    sign: () => clean(document.body.innerText).replace(/\d+/g, '').slice(0, 3000)
  };
})();
