import type { Brain, Tunes } from './brain';
import type { Check, Device, Draft, El, Op, Profile, Scan, Source } from './types';
import { SAY, langOf, load, num, overlap, plural, priceText, quote, similar, words, type Lang } from './words';

export const SRC = {
  contrast: { name: 'WCAG 2.2, контраст', url: 'https://www.w3.org/TR/WCAG22/#contrast-minimum' },
  target: { name: 'WCAG 2.2, размер кнопок', url: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html' },
  fold: { name: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/scrolling-and-attention/' },
  cart: { name: 'Baymard, причины отказа', url: 'https://baymard.com/blog/cart-abandonment-rate' },
  guest: { name: 'Baymard, покупка без регистрации', url: 'https://baymard.com/research-articles/make-guest-checkout-prominent' },
  fields: { name: 'Baymard, статистика форм', url: 'https://baymard.com/blog/ux-statistics' },
  urgency: { name: 'Your Europe, запрещённые приёмы', url: 'https://europa.eu/youreurope/citizens/consumers/unfair-treatment/unfair-commercial-practices/index_en.htm' },
  progress: { name: 'Conrad et al., 2010', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2910434' }
} satisfies Record<string, Source>;

export type Page = 'landing' | 'product' | 'cart' | 'checkout' | 'quiz';
export type Ctx = { scan: Scan; profile: Profile; device: Device; page: Page; tune?: Tunes };
/** Порог проверки. Его можно менять в новой версии, если проверенные примеры показывают, что так точнее. */
export type Limit = { name: string; unit: string; value: number; min: number; max: number; step: number };
type Rule = { id: string; name: string; weight: number; on: Page[]; limit?: Limit; run: (c: Ctx) => Omit<Draft, 'rule'> | null };

const VAGUE = /^(отправить|подробнее|узнать больше|читать далее|далее|жми|нажмите|кликните|ок|ok|submit|send|click here|learn more|read more|more|wyślij|więcej|dowiedz się więcej)[.!]?$/i;
const MONEY = /\d[\d\s.,]*\s?(₽|руб|\$|€|£|zł|₴|₸|eur|usd|pln|byn)|(\$|€|£)\s?\d/i;
const TRUST = /отзыв|рейтинг|гаранти|возврат денег|вернём деньги|★|review|rating|guarantee|money back|opini|gwarancj/i;
// Бесплатному товару цена не нужна. Бесплатная доставка или пробный урок сюда не относятся.
const FREE = /бесплатн[а-яё]*(?![а-яё]|\s+(доставк|возврат|пробн|консультац|урок|замер))|(?<![a-z])free(?![a-z]|[\s-]+(shipping|delivery|returns?|trial|consultation|quote|sample))|open[\s-]source|darmow[a-ząęó]*(?![a-ząęó]|\s+(dostaw|wysył|zwrot|próbn|konsultac|lekcj))/i;
const SEARCH = /поиск|найти|search|szukaj|^(q|s|query)$/i;
const URGENT = /осталось\s+(всего\s+)?\d+|только сегодня|успей|до конца акции|\d{1,2}\s*:\s*\d{2}\s*:\s*\d{2}|only \d+ left|hurry|ends (today|in)|zosta(ło|ły) \d+|tylko dziś/i;
const EXTRA = /отчеств|компани|организаци|должност|факс|рожден|откуда.*узнал|how did you|company|job title|middle name|birth|fax|gender|firma|stanowisko/i;

const LANG: [RegExp, Lang][] = [[/(?<![а-яё])рус|russ/i, 'ru'], [/англ|engl/i, 'en'], [/поль|pol/i, 'pl']], LANG_NAME = { ru: 'русский', en: 'английский', pl: 'польский' };
/** Приводит знак или код валюты к одному виду: «руб» и «₽» это одно и то же. */
const coin = (s: string) => /₽|руб|rub/i.test(s) ? '₽' : /\$|usd/i.test(s) ? '$' : /€|eur/i.test(s) ? '€' : /£|gbp/i.test(s) ? '£' : /zł|pln/i.test(s) ? 'zł' : /₴|uah|грн/i.test(s) ? '₴' : /₸|kzt/i.test(s) ? '₸' : '';

const lim = (c: Ctx, id: string) => c.tune?.[id]?.limit ?? LIMITS[id].value;
const main = (c: Ctx) => c.scan.els.filter(e => !e.fixed && !e.nav);
/** Поля, куда человек вписывает свои данные. Строка поиска сюда не входит. */
const fields = (c: Ctx) => main(c).filter(e => e.role === 'input' && e.type !== 'search' && !SEARCH.test(e.name) && !SEARCH.test(e.text));
const actions = (c: Ctx) => main(c).filter(e => e.role === 'action' && e.text);
const h1Of = (c: Ctx) => main(c).find(e => e.role === 'h1');
const by = (c: Ctx, id: string) => c.scan.blocks.find(b => b.id === id);
/** Главный призыв страницы: первая залитая кнопка с понятным текстом. */
export const mainAction = (c: Ctx) => actions(c).find(a => a.filled && !VAGUE.test(a.text)) ?? actions(c).find(a => !VAGUE.test(a.text));

/** Заголовок над полями и кнопка под ними: по ним видно, что это за форма. */
function around(c: Ctx, f: El[]) {
  const top = Math.min(...f.map(e => e.y)), end = Math.max(...f.map(e => e.y + e.h)), form = f[0].form;
  const head = main(c).filter(e => (e.role === 'h1' || e.role === 'heading') && e.y < top && top - e.y < 400).pop(), btn = actions(c).find(a => a.form === form && a.y >= end && a.y - end < 200);
  return [head, btn].flatMap(e => e ? [e.id] : []);
}

const VERB: [RegExp, string][] = [[/^получите\s/i, 'Получить '], [/^закажите\s/i, 'Заказать '], [/^выберите\s/i, 'Выбрать '], [/^попробуйте\s/i, 'Попробовать '], [/^запишитесь\s/i, 'Записаться '], [/^get\s/i, 'Get '], [/^try\s/i, 'Try ']];
function buttonText(c: Ctx, a: El) {
  const near = main(c).filter(e => (e.role === 'heading' || e.role === 'h1') && e.block === a.block && e.y < a.y).pop()?.text ?? '';
  for (const [re, v] of VERB) if (re.test(near)) return v + words(near.replace(re, '').replace(/[.!]$/, '')).slice(0, 4).join(' ');
  return mainAction(c)?.text ?? SAY[langOf(c.scan)].order;
}
const lightBg = (hex: string) => parseInt(hex.slice(1, 3), 16) * .3 + parseInt(hex.slice(3, 5), 16) * .59 + parseInt(hex.slice(5, 7), 16) * .11 > 140;

export const RULES: Rule[] = [
  { id: 'overlay', name: 'Ничего не закрывает страницу', weight: 3, on: ['landing', 'product', 'cart', 'checkout', 'quiz'], run: ({ scan }) => {
    if (!scan.overlay) return null;
    return { certainty: 'inference', level: 'high', title: 'Окно закрывает страницу сразу после входа',
      remove: 'Всплывающее окно, которое появляется до знакомства с предложением', replace: 'Сразу показывать страницу. Подписку предлагать в самом низу или после заказа',
      why: 'Человек ещё не понял, что вы продаёте, а его уже просят об услуге. Легче закрыть вкладку, чем разбираться.',
      evidence: [['Когда появляется', 'сразу после загрузки']], targets: [scan.overlay], patch: [{ op: 'hide', el: scan.overlay }] };
  } },

  { id: 'headline', name: 'Заголовок объясняет, что вы продаёте', weight: 3, on: ['landing'], limit: { name: 'Самый длинный заголовок', unit: 'слов', value: 14, min: 8, max: 22, step: 1 }, run: c => {
    const max = lim(c, 'headline'), h = h1Of(c), p = c.profile, n = h ? words(h.text).length : 0;
    if (!h) {
      const first = main(c)[0]; if (!first) return null;
      return { certainty: 'fact', level: 'high', title: 'На странице нет главного заголовка', remove: 'Первый экран без ответа на вопрос «что это»', replace: p.offer ? quote(p.offer) : 'Заголовок: что это, для кого и какой результат', why: 'По заголовку человек решает, остаться или уйти.', evidence: [['Заголовков первого уровня', '0']], targets: [first.id], patch: p.offer ? [{ op: 'insert', el: first.id, where: 'before', type: 'price', value: p.offer }] : [] };
    }
    const unclear = p.product && overlap(h.text, `${p.product} ${p.offer}`) === 0;
    if (!unclear && n <= max) return null;
    return { certainty: 'inference', level: unclear ? 'high' : 'medium', title: unclear ? 'По заголовку непонятно, что вы продаёте' : 'Заголовок слишком длинный',
      remove: quote(h.text), replace: p.offer ? quote(p.offer) : 'Одна фраза: что это, для кого и какой результат',
      why: unclear ? 'Красивая фраза подошла бы любому бизнесу. Человек должен за пару секунд узнать свой товар и свою выгоду.' : 'Длинную фразу пробегают глазами и теряют главное.',
      evidence: unclear ? [['Слов о товаре в заголовке', '0'], ['Ваш товар', p.product]] : [['Слов в заголовке', String(n)], ['Ориентир', `до ${max}`]],
      factor: p.audience ? `Аудитория: ${p.audience}` : undefined, targets: [h.id], patch: p.offer ? [{ op: 'text', el: h.id, value: p.offer }] : [] };
  } },

  { id: 'first-action', name: 'Кнопка видна без прокрутки', weight: 3, on: ['landing', 'product'], run: c => {
    const all = actions(c), view = c.scan.view; if (!all.length || all.some(a => a.y + a.h <= view)) return null;
    const h = h1Of(c), first = all.reduce((a, b) => a.y < b.y ? a : b), text = mainAction(c)?.text ?? SAY[langOf(c.scan)].order;
    const after = main(c).filter(e => e.role === 'text' && h && e.block === h.block && e.y >= h.y + h.h && e.y < view * .8 && words(e.text).length > 3)[0] ?? h ?? main(c)[0];
    return { certainty: 'fact', level: 'high', title: 'На первом экране нет кнопки', remove: 'Пустой первый экран, где нечего нажать', replace: `Кнопка ${quote(text)} сразу под заголовком`,
      why: 'Около 57% времени просмотра приходится на первый экран. Кто готов купить сразу, не должен искать кнопку.',
      evidence: [['До первой кнопки', `${num(first.y / view, 1)} экрана прокрутки`]], source: SRC.fold, targets: [after.id], patch: [{ op: 'insert', el: after.id, where: 'after', type: 'button', value: text, like: mainAction(c)?.id }] };
  } },

  { id: 'one-action', name: 'На экране один главный призыв', weight: 2, on: ['landing', 'product', 'cart'], limit: { name: 'Сколько кнопок рядом уже много', unit: 'кнопок', value: 3, min: 2, max: 6, step: 1 }, run: c => {
    const groups = new Map<string, El[]>(); actions(c).filter(a => a.h >= 28).forEach(a => { if (!c.scan.els.some(e => e.role === 'input' && e.form && e.form === a.form)) groups.set(a.block, [...(groups.get(a.block) ?? []), a]); });
    for (const g of groups.values()) {
      const near = g.filter(a => Math.abs(a.y - g[0].y) < 320), names = new Set(near.map(a => a.text)); if (names.size < lim(c, 'one-action') || names.size > 6) continue;
      const keep = near.find(a => a.filled && !VAGUE.test(a.text)) ?? near[0], rest = near.filter(a => a !== keep);
      return { certainty: 'inference', level: 'medium', title: `Рядом ${plural(names.size, 'кнопка', 'кнопки', 'кнопок')}, и непонятно, какая главная`, remove: rest.map(a => quote(a.text)).join(', '), replace: `Оставить одну кнопку: ${quote(keep.text)}`,
        why: 'Когда вариантов несколько, человек выбирает, что нажать, вместо того чтобы нажать.', evidence: [['Кнопок рядом', String(names.size)]], targets: rest.map(a => a.id), frame: [keep.id], patch: rest.map(a => ({ op: 'hide' as const, el: a.id })) };
    }
    return null;
  } },

  { id: 'button-text', name: 'Кнопки говорят, что будет дальше', weight: 2, on: ['landing', 'product', 'cart', 'checkout'], run: c => {
    const a = actions(c).filter(a => VAGUE.test(a.text)).sort((x, y) => +y.filled - +x.filled || +!!y.form - +!!x.form)[0]; if (!a) return null; const text = buttonText(c, a);
    return { certainty: 'inference', level: a.form ? 'high' : 'medium', title: 'Кнопка не говорит, что человек получит', remove: quote(a.text), replace: quote(text), why: 'Слово на кнопке описывает работу для человека, а не результат. Назовите то, что он получит после нажатия.', evidence: [['Текст кнопки', a.text]], targets: [a.id], patch: [{ op: 'text', el: a.id, value: text }] };
  } },

  { id: 'price', name: 'Цена указана', weight: 2, on: ['landing', 'product'], run: c => {
    if (MONEY.test(c.scan.text) || FREE.test(c.scan.text)) return null; const p = c.profile, l = load(p), at = mainAction(c); if (!at) return null; const t = priceText(p);
    return { certainty: 'fact', level: 'medium', title: 'На странице нет цены', remove: 'Молчание о цене', replace: t ? `${quote(t)} рядом с кнопкой` : 'Цена или диапазон цен рядом с кнопкой', why: 'Без цены человек предполагает худшее или уходит искать её у конкурентов.' + (l !== null && l < 5 ? ' Ваша цена занимает небольшую часть дохода, прятать её незачем.' : ''),
      evidence: [['Цен найдено', '0']], factor: l !== null ? `Платёжеспособность: цена это ${num(l, 1)}% месячного дохода сегмента` : undefined, targets: [at.id], patch: t ? [{ op: 'insert', el: at.id, where: 'before', type: 'price', value: t }] : [] };
  } },

  { id: 'language', name: 'Язык страницы совпадает с языком рынка', weight: 3, on: ['landing'], run: c => {
    const want = LANG.find(([re]) => re.test(c.profile.language)), have = langOf(c.scan), h = h1Of(c) ?? main(c)[0]; if (!want || want[1] === have || !h) return null;
    return { certainty: 'inference', level: 'high', title: 'Страница написана не на языке покупателя', remove: `Текст на другом языке: ${quote(h.text, 60)}`, replace: `Вся страница, форма и письма на языке рынка: ${c.profile.language.toLowerCase()}`, why: 'На чужом языке человек хуже понимает условия и боится ошибиться при оплате.', evidence: [['Язык страницы', LANG_NAME[have]], ['Язык рынка', c.profile.language]], factor: `Язык и страна: ${[c.profile.language, c.profile.country].filter(Boolean).join(', ')}`, targets: [h.id], patch: [] };
  } },

  { id: 'currency', name: 'Цена в валюте рынка', weight: 2, on: ['landing', 'product', 'cart'], run: c => {
    const mine = coin(c.profile.currency); if (!mine) return null; const e = main(c).find(e => e.role !== 'input' && MONEY.test(e.text) && words(e.text).length < 25); if (!e) return null;
    const there = coin(e.text.match(MONEY)![0]); if (!there || coin(c.scan.text.match(MONEY)?.[0] ?? '') === mine || there === mine) return null;
    return { certainty: 'fact', level: 'high', title: 'Цена указана в чужой валюте', remove: quote(e.text, 60), replace: `Цена в ${c.profile.currency}. Сумму поставьте сами, курс мы не угадываем`, why: 'Человек вынужден пересчитывать и ждать, сколько на самом деле спишет банк.', evidence: [['Валюта на странице', there], ['Валюта рынка', c.profile.currency]], factor: c.profile.country ? `Страна: ${c.profile.country}` : undefined, targets: [e.id], patch: [] };
  } },

  { id: 'afford', name: 'Высокая цена объяснена', weight: 2, on: ['landing', 'product'], limit: { name: 'С какой доли дохода цена высокая', unit: '%', value: 10, min: 4, max: 30, step: 2 }, run: c => {
    const l = load(c.profile), at = mainAction(c); if (l === null || l < lim(c, 'afford') || !at || /рассрочк|частями|в кредит|installment|pay later|raty|klarna|blik później/i.test(c.scan.text)) return null;
    return { certainty: 'inference', level: l >= 25 ? 'high' : 'medium', title: `Цена занимает ${num(l)}% месячного дохода, и это никак не смягчено`, remove: 'Большая сумма без вариантов оплаты', replace: 'Рассрочка, меньший пакет или пробный период рядом с кнопкой. Выберите то, что вы правда готовы предложить', why: 'Для вашей аудитории это заметная покупка. Без способа начать с малого человек откладывает решение.', evidence: [['Доля дохода', `${num(l, 1)}%`], ['Слов о рассрочке', '0']], factor: `Платёжеспособность: ${num(l, 1)}% месячного дохода сегмента`, targets: [at.id], patch: [] };
  } },

  { id: 'trust', name: 'Есть отзывы или гарантия', weight: 2, on: ['landing', 'product'], run: c => {
    if (TRUST.test(c.scan.text)) return null; const f = fields(c).find(e => !['checkbox', 'radio'].includes(e.type)), at = by(c, (f ?? mainAction(c))?.block ?? ''); if (!at) return null;
    const head = main(c).find(e => e.block === at.id) ?? main(c)[0];
    return { certainty: 'inference', level: 'medium', title: 'Нет ни одного доказательства от покупателей', remove: f ? 'Просьба оставить данные без единого отзыва рядом' : 'Предложение без единого отзыва рядом', replace: `Один-два настоящих отзыва с именем и фото прямо перед ${f ? 'формой' : 'этим предложением'}`, why: 'Словам другого покупателя верят больше, чем обещаниям продавца. Рядом с решением они отвечают на последнее сомнение.', evidence: [['Отзывов, оценок и гарантий', '0']], targets: [head.id], patch: [{ op: 'insert', el: head.id, where: 'before', type: 'placeholder', value: SAY[langOf(c.scan)].review }] };
  } },

  { id: 'form', name: 'Форма просит только нужное', weight: 3, on: ['landing', 'product', 'checkout'], limit: { name: 'Сколько полей ещё не много', unit: 'полей', value: 4, min: 2, max: 8, step: 1 }, run: c => {
    const inputs = fields(c).filter(e => !['checkbox', 'radio'].includes(e.type)); const id = inputs.find(e => e.form)?.form ?? '';
    const f = inputs.filter(e => e.form === id && !['password'].includes(e.type)); const isMail = (e: El) => e.type === 'email' || /mail|почт/i.test(e.name + e.text), isTel = (e: El) => e.type === 'tel' || /телефон|phone|tel/i.test(e.name + e.text), isName = (e: El) => /^(ваше )?(имя|name|imię)/i.test(e.text) || /^name$/i.test(e.name);
    const extra = c.page === 'checkout' ? f.filter(e => EXTRA.test(e.text + ' ' + e.name)) : f.length > lim(c, 'form') ? f.filter(e => e !== (f.find(isMail) ?? f.find(isTel)) && e !== f.find(isName)) : [];
    if (!extra.length) return null;
    return { certainty: 'inference', level: c.page === 'checkout' ? 'medium' : 'high', title: `Форма просит ${plural(f.length, 'поле', 'поля', 'полей')}, нужно ${f.length - extra.length}`, remove: extra.map(e => quote(e.text || e.name)).join(', '), replace: `Оставить: ${f.filter(e => !extra.includes(e)).map(e => (e.text || e.name).toLowerCase()).join(', ')}. Остальное спросить после заказа`,
      why: 'Каждое лишнее поле это ещё одна причина отложить. ' + (c.page === 'checkout' ? 'Среднее оформление заказа почти вдвое длиннее, чем нужно.' : 'Чтобы ответить человеку, хватит имени и одного контакта.'), evidence: [['Полей сейчас', String(f.length)], ['Можно убрать', String(extra.length)]], source: c.page === 'checkout' ? SRC.fields : undefined, targets: extra.map(e => e.id), frame: around(c, f), patch: extra.map(e => ({ op: 'hide' as const, el: e.id })) };
  } },

  { id: 'account', name: 'Можно купить без регистрации', weight: 3, on: ['checkout'], run: c => {
    const p = main(c).filter(e => e.role === 'input' && e.type === 'password'); if (!p.length) return null;
    return { certainty: 'inference', level: 'high', title: 'Чтобы заказать, заставляют придумать пароль', remove: p.map(e => quote(e.text || 'Пароль')).join(', '), replace: 'Заказ без регистрации. Создать аккаунт предложить после оплаты', why: 'В опросе Baymard 24% покупателей из США за квартал хотя бы раз бросали корзину только из-за обязательной регистрации.', evidence: [['Полей с паролем', String(p.length)]], source: SRC.guest, targets: p.map(e => e.id), frame: around(c, p), patch: p.map(e => ({ op: 'hide' as const, el: e.id })) };
  } },

  { id: 'delivery', name: 'Полная цена видна до оформления', weight: 3, on: ['cart', 'product'], run: c => {
    const t = main(c).find(e => e.role === 'text' && /(доставк|shipping|delivery|dostaw).*(рассчит|позже|следующ|при оформлении|calculated|next step|checkout|kolejnym)/i.test(e.text)); if (!t) return null; const say = SAY[langOf(c.scan)].delivery;
    return { certainty: 'fact', level: 'high', title: 'Стоимость доставки спрятана до следующего шага', remove: quote(t.text), replace: `${quote(say)}. Впишите свои суммы`, why: 'Неожиданные доплаты стоят на первом месте среди причин бросить корзину: их называют 40% покупателей в опросе Baymard.', evidence: [['Сумма доставки в корзине', 'не указана']], source: SRC.cart, targets: [t.id], patch: [{ op: 'text', el: t.id, value: say }, { op: 'style', el: t.id, css: { color: t.color, 'font-weight': '600' } }] };
  } },

  { id: 'promo', name: 'Промокод не отвлекает от оплаты', weight: 1, on: ['cart', 'checkout'], run: c => {
    const i = main(c).find(e => e.role === 'input' && /промокод|купон|promo|coupon|rabat/i.test(e.text + e.name)); if (!i) return null; const say = SAY[langOf(c.scan)].promo;
    return { certainty: 'hypothesis', level: 'low', title: 'Поле промокода отправляет искать скидку', remove: 'Открытое поле «Промокод»', replace: `Небольшая ссылка ${quote(say)}, поле открывается по нажатию`, why: 'Пустое поле подсказывает, что кто-то платит меньше. Часть людей уйдёт искать код и может не вернуться.', evidence: [['Поле промокода', 'открыто всегда']], targets: [i.id], patch: [{ op: 'insert', el: i.id, where: 'before', type: 'note', value: say }, { op: 'hide', el: i.id }] };
  } },

  { id: 'urgency', name: 'Нет сомнительной срочности', weight: 2, on: ['landing', 'product', 'cart', 'checkout'], run: c => {
    const t = main(c).filter(e => (e.role === 'text' || e.role === 'heading') && URGENT.test(e.text) && words(e.text).length < 25); if (!t.length) return null;
    return { certainty: 'hypothesis', level: 'medium', title: 'Срочность выглядит придуманной', remove: t.slice(0, 2).map(e => quote(e.text)).join(', '), replace: 'Настоящая дата и причина, например «Собираем заказы до пятницы». Если срока нет, ничего не писать', why: 'Мы не можем проверить, правда ли это. Если остаток или таймер ненастоящие, в ЕС это запрещённый приём, а покупатели перестают верить и остальному тексту.', evidence: [['Найдено', quote(t[0].text, 60)]], source: SRC.urgency, targets: t.map(e => e.id), patch: t.map(e => ({ op: 'hide' as const, el: e.id })) };
  } },

  { id: 'wall', name: 'Текст легко пробежать глазами', weight: 1, on: ['landing', 'product'], limit: { name: 'Самый длинный абзац', unit: 'слов', value: 45, min: 25, max: 90, step: 5 }, run: c => {
    const max = lim(c, 'wall'), t = main(c).filter(e => e.role === 'text' && words(e.text).length > max).sort((a, b) => b.text.length - a.text.length)[0]; if (!t) return null;
    const items = (t.text.match(/[^.!?]+[.!?]?/g) ?? []).map(s => s.trim()).filter(s => words(s).length > 2), short = [...items].sort((a, b) => a.length - b.length).slice(0, 4), list = items.filter(s => short.includes(s)).map(s => s.replace(/\.$/, ''));
    return { certainty: 'inference', level: 'low', title: 'Важное утонуло в длинном абзаце', remove: `Сплошной текст: ${quote(t.text, 70)}`, replace: list.length > 1 ? `${plural(list.length, 'короткий пункт', 'коротких пункта', 'коротких пунктов')} из вашего же текста` : 'Три-четыре коротких пункта', why: 'На телефоне такой абзац занимает почти весь экран. Его пролистывают, и доводы остаются непрочитанными.', evidence: [['Слов подряд', String(words(t.text).length)], ['Ориентир', `до ${max}`]], targets: [t.id], patch: list.length > 1 ? [{ op: 'list', el: t.id, items: list }] : [] };
  } },

  { id: 'contrast', name: 'Текст хорошо видно', weight: 2, on: ['landing', 'product', 'cart', 'checkout', 'quiz'], limit: { name: 'С какой доли нормы WCAG текст бледный', unit: '%', value: 92, min: 60, max: 100, step: 4 }, run: c => {
    const part = lim(c, 'contrast') / 100, need = (e: El) => e.size >= 24 || (e.size >= 18.7 && e.weight >= 700) ? 3 : 4.5;
    const bad = c.scan.els.filter(e => !e.fixed && e.role !== 'image' && e.role !== 'input' && e.text && e.contrast !== null && e.contrast < need(e) * part); if (!bad.length) return null;
    const worth = (e: El) => (need(e) / (e.contrast ?? 21) - 1) * 4 + (e.role === 'action' ? 1 : 0) + (MONEY.test(e.text) ? 2 : 0) + (e.nav ? -3 : 0), top = [...bad].sort((a, b) => worth(b) - worth(a))[0];
    const group = bad.filter(e => e.block === top.block && Math.abs(e.y - top.y) < 560).slice(0, 14);
    const fix = (e: El): Op => ({ op: 'style', el: e.id, css: e.role === 'action' && e.filled ? (lightBg(e.bg) ? { color: '#111111' } : { color: '#ffffff', 'background-color': '#1d1d1d' }) : { color: lightBg(e.bg) ? '#2b2b2b' : '#ffffff' } });
    return { certainty: 'fact', level: (top.role === 'action' || MONEY.test(top.text)) && (top.contrast ?? 21) < 3 ? 'high' : 'medium', title: top.role === 'action' ? 'Текст на кнопке плохо видно' : (top.contrast ?? 21) < 2 ? 'Важный текст почти не видно' : 'Бледный текст плохо видно', remove: `Бледный цвет ${top.color} на фоне ${top.bg}`, replace: `Тёмный текст с контрастом не ниже ${num(need(top), 1)}`.replace('Тёмный', lightBg(top.bg) ? 'Тёмный' : 'Светлый'), why: 'На солнце и на старом телефоне такой текст пропадает. Человек не увидит условие или решит, что его прячут.', evidence: [['Контраст', num(top.contrast ?? 0, 1)], ['Норма', `от ${num(need(top), 1)}`], ['Таких мест', String(bad.length)]], source: SRC.contrast, targets: group.map(e => e.id), patch: group.map(fix) };
  } },

  { id: 'tap', name: 'По кнопкам легко попасть пальцем', weight: 1, on: ['landing', 'product', 'cart', 'checkout', 'quiz'], limit: { name: 'Самая низкая удобная кнопка', unit: 'px', value: 40, min: 24, max: 48, step: 2 }, run: c => {
    if (c.device !== 'phone') return null; const bad = actions(c).filter(a => a.h < lim(c, 'tap')); if (!bad.length) return null; const low = bad.reduce((a, b) => a.h < b.h ? a : b), group = bad.filter(a => a.block === low.block && Math.abs(a.y - low.y) < 300).slice(0, 6);
    return { certainty: 'fact', level: low.h < 24 ? 'medium' : 'low', title: 'В кнопку трудно попасть пальцем', remove: `Высота ${low.h} px`, replace: 'Высота от 44 px и отступ между кнопками', why: 'Промахи раздражают и открывают не ту страницу. 24 px это минимум стандарта, 44 px его усиленная норма.', evidence: [['Высота', `${low.h} px`], ['Таких кнопок', String(bad.length)]], source: SRC.target, targets: group.map(a => a.id), patch: group.map(a => ({ op: 'style' as const, el: a.id, css: { 'min-height': '48px', padding: '12px 20px', 'box-sizing': 'border-box', 'font-size': `${Math.max(16, a.size)}px`, display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center' } })) };
  } }
];

/** Проверки, у которых нет отдельного правила в списке выше: они смотрят на квиз целиком или на пару страниц. */
export const EXTRA_RULES: { id: string; name: string; limit?: Limit }[] = [
  { id: 'promise', name: 'Страницы продолжают друг друга' },
  { id: 'quiz-time', name: 'Сказано, сколько это займёт' }, { id: 'quiz-progress', name: 'Видно, сколько осталось' }, { id: 'quiz-twins', name: 'Вопросы не повторяются' },
  { id: 'quiz-length', name: 'Вопросов не слишком много', limit: { name: 'Самый длинный квиз', unit: 'вопросов', value: 7, min: 4, max: 14, step: 1 } },
  { id: 'quiz-options', name: 'Вариантов ответа не слишком много', limit: { name: 'Сколько вариантов ещё не много', unit: 'вариантов', value: 6, min: 4, max: 12, step: 1 } },
  { id: 'quiz-open', name: 'Ответы выбирают, а не печатают' }, { id: 'quiz-private', name: 'Личные вопросы объяснены' }, { id: 'quiz-contact', name: 'Результат показывают до просьбы о контактах' }
];
export const ALL_RULES: { id: string; name: string; limit?: Limit }[] = [...RULES, ...EXTRA_RULES];
export const LIMITS = Object.fromEntries(ALL_RULES.flatMap(r => r.limit ? [[r.id, r.limit]] : [])) as Record<string, Limit>;
export const ruleName = (id: string) => ALL_RULES.find(r => r.id === id)?.name ?? (id === 'ai-text' ? 'Совет Claude по тексту' : id);

export function runRules(c: Ctx, skip: string[] = []): { drafts: Draft[]; checks: Check[] } {
  const drafts: Draft[] = [], checks: Check[] = [];
  for (const r of RULES) {
    const t = c.tune?.[r.id]; if (!r.on.includes(c.page) || skip.includes(r.id) || t?.off) continue;
    const d = r.run(c); if (d && t?.level) d.level = t.level; checks.push({ rule: r.id, name: r.name, weight: r.weight, ok: !d }); if (d) drafts.push({ rule: r.id, by: 'rule', ...d });
  }
  return { drafts, checks };
}

export function pageOf(s: Scan, first: boolean): Page {
  const t = `${s.title} ${s.els.filter(e => e.role === 'h1').map(e => e.text).join(' ')}`;
  if (/корзин|cart|basket|koszyk/i.test(t)) return 'cart';
  if (/оформлен|checkout|оплат|zamówieni|płatno/i.test(t) || s.els.some(e => /адрес|address|индекс|zip|card.?number|номер карты/i.test(e.name + e.text) && e.role === 'input')) return 'checkout';
  return first ? 'landing' : 'product';
}

/** Факты базы знаний, которые подходят и к совету, и к рынку. */
export function factsFor(rule: string, p: Profile, facts: Brain['facts']) {
  const hit = (want: string, have: string) => !want || have.toLowerCase().includes(want.toLowerCase());
  return facts.filter(f => (!rule || f.rule === rule) && hit(f.country, p.country) && hit(f.language, p.language) && hit(f.niche, p.product)).slice(0, rule ? 2 : 20).map(({ text, source }) => ({ text, source }));
}

/** Обещание кнопки должно продолжаться на следующем экране. */
export function mismatch(from: Ctx, to: Ctx): Draft | null {
  const a = mainAction(from), h = h1Of(to); if (!a || !h || similar(a.text, h.text) > 0 || similar(h.text, a.text) > 0) return null;
  return { rule: 'promise', by: 'rule', certainty: 'hypothesis', level: 'medium', title: 'Страница не продолжает обещание кнопки', remove: quote(h.text), replace: `Заголовок словами кнопки: ${quote(a.text)}`, why: `Человек нажал ${quote(a.text)}, а увидел ${quote(h.text)}. Секунда сомнения «туда ли я попал» может стоить вам части посетителей.`, evidence: [['Кнопка на прошлом шаге', a.text], ['Общих слов', '0']], targets: [h.id], patch: [{ op: 'text', el: h.id, value: a.text }] };
}
