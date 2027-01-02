import type { Brain, Tunes } from './brain';
import type { Check, Device, Draft, El, Op, Profile, Scan, Source } from './types';
import { SAY, langOf, load, num, overlap, plural, priceText, quote, similar, words, type Lang } from './words';

export const SRC = {
  contrast: { name: 'WCAG 2.2, contrast', url: 'https://www.w3.org/TR/WCAG22/#contrast-minimum' },
  target: { name: 'WCAG 2.2, target size', url: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html' },
  fold: { name: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/scrolling-and-attention/' },
  cart: { name: 'Baymard, reasons for abandonment', url: 'https://baymard.com/blog/cart-abandonment-rate' },
  guest: { name: 'Baymard, guest checkout', url: 'https://baymard.com/research-articles/make-guest-checkout-prominent' },
  fields: { name: 'Baymard, form statistics', url: 'https://baymard.com/blog/ux-statistics' },
  urgency: { name: 'Your Europe, unfair practices', url: 'https://europa.eu/youreurope/citizens/consumers/unfair-treatment/unfair-commercial-practices/index_en.htm' },
  progress: { name: 'Conrad et al., 2010', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2910434' }
} satisfies Record<string, Source>;

export type Page = 'landing' | 'product' | 'cart' | 'checkout' | 'quiz';
export type Ctx = { scan: Scan; profile: Profile; device: Device; page: Page; tune?: Tunes };
/** Порог проверки. Его можно менять в новой версии, если проверенные примеры показывают, что так точнее. */
export type Limit = { name: string; unit: string; value: number; min: number; max: number; step: number };
type Rule = { id: string; name: string; weight: number; on: Page[]; limit?: Limit; run: (c: Ctx) => Omit<Draft, 'rule'> | null };

const VAGUE = /^(next|continue|отправить|подробнее|узнать больше|читать далее|далее|жми|нажмите|кликните|ок|ok|submit|send|click here|learn more|read more|more|wyślij|więcej|dowiedz się więcej)[.!]?$/i;
const MORE = /подробнее|узнать больше|читать далее|learn more|read more|^more|więcej/i;
const MONEY = /\d[\d\s.,]*\s?(₽|руб|\$|€|£|zł|₴|₸|eur|usd|pln|byn)|(\$|€|£)\s?\d/i;
const TRUST = /отзыв|рейтинг|гаранти|возврат денег|вернём деньги|★|review|rating|guarantee|money back|opini|gwarancj|testimonial|trusted by|risk.free|\d[\d.,]*\s*(\+|k\b|m\b|million|billion)?\+?\s*(happy |registered |active )?(customers|users|people|members|businesses|teams|organizations|learners)/i;
// Бесплатному товару цена не нужна. Бесплатная доставка или пробный урок сюда не относятся.
const FREE = /бесплатн[а-яё]*(?![а-яё]|\s+(доставк|возврат|пробн|консультац|урок|замер))|(?<![a-z])free(?![a-z]|[\s-]+(shipping|delivery|returns?|trial|consultation|quote|sample))|open[\s-]source|darmow[a-ząęó]*(?![a-ząęó]|\s+(dostaw|wysył|zwrot|próbn|konsultac|lekcj))/i;
const SEARCH = /поиск|найти|search|szukaj|^(q|s|query)$/i;
const URGENT = /осталось\s+(всего\s+)?\d+|только сегодня|успей|до конца акции|\d{1,2}\s*:\s*\d{2}\s*:\s*\d{2}|only \d+ ([a-z]+ )?left|hurry|ends (today|in)|zosta(ło|ły) \d+|tylko dziś/i;
const EXTRA = /отчеств|компани|организаци|должност|факс|рожден|откуда.*узнал|how did you|company|job title|middle name|birth|fax|gender|firma|stanowisko/i;

const LANG: [RegExp, Lang][] = [[/(?<![а-яё])рус|russ/i, 'ru'], [/англ|engl/i, 'en'], [/поль|pol/i, 'pl']], LANG_NAME = { ru: 'Russian', en: 'English', pl: 'Polish' };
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

const VERB: [RegExp, string][] = [[/^получите\s/i, 'Получить '], [/^закажите\s/i, 'Заказать '], [/^выберите\s/i, 'Выбрать '], [/^попробуйте\s/i, 'Попробовать '], [/^запишитесь\s/i, 'Записаться '], [/^get\s/i, 'Get '], [/^choose\s/i, 'Choose '], [/^order\s/i, 'Order '], [/^book\s/i, 'Book '], [/^try\s/i, 'Try ']];
function buttonText(c: Ctx, a: El) {
  const near = main(c).filter(e => (e.role === 'heading' || e.role === 'h1') && e.block === a.block && e.y < a.y).pop()?.text ?? '';
  for (const [re, v] of VERB) if (re.test(near)) return v + words(near.replace(re, '').replace(/[.!]$/, '')).slice(0, 4).join(' ');
  return mainAction(c)?.text ?? SAY[langOf(c.scan)].order;
}
const lightBg = (hex: string) => parseInt(hex.slice(1, 3), 16) * .3 + parseInt(hex.slice(3, 5), 16) * .59 + parseInt(hex.slice(5, 7), 16) * .11 > 140;

export const RULES: Rule[] = [
  { id: 'overlay', name: 'Nothing covers the page', weight: 3, on: ['landing', 'product', 'cart', 'checkout', 'quiz'], run: ({ scan }) => {
    if (!scan.overlay) return null;
    return { certainty: 'inference', level: 'high', title: 'A pop-up covers the page on arrival',
      remove: 'The pop-up that appears before people have seen your offer', replace: 'Show the page right away. Offer the newsletter at the very bottom or after the order',
      why: 'Visitors don’t know what you sell yet, and you already ask them for a favor. Closing the tab is easier than figuring it out.',
      evidence: [['When it appears', 'right after loading']], targets: [scan.overlay], patch: [{ op: 'hide', el: scan.overlay }] };
  } },

  { id: 'headline', name: 'The headline says what you sell', weight: 3, on: ['landing'], limit: { name: 'Самый длинный заголовок', unit: 'слов', value: 14, min: 8, max: 22, step: 1 }, run: c => {
    const max = lim(c, 'headline'), h = h1Of(c), p = c.profile, n = h ? words(h.text).length : 0;
    if (!h) {
      const first = main(c)[0]; if (!first) return null;
      return { certainty: 'fact', level: 'high', title: 'The page has no main headline', remove: 'A first screen that never answers “what is this?”', replace: p.offer ? quote(p.offer) : 'A headline: what it is, who it is for and what they get', why: 'People decide whether to stay or leave by the headline.', evidence: [['Main headlines found', '0']], targets: [first.id], patch: p.offer ? [{ op: 'insert', el: first.id, where: 'before', type: 'price', value: p.offer }] : [] };
    }
    const unclear = p.product && overlap(h.text, `${p.product} ${p.offer}`) === 0;
    if (!unclear && n <= max) return null;
    return { certainty: 'inference', level: unclear ? 'high' : 'medium', title: unclear ? 'The headline doesn’t say what you sell' : 'The headline is too long',
      remove: quote(h.text), replace: p.offer ? quote(p.offer) : 'One line: what it is, who it is for and what they get',
      why: unclear ? 'This line would fit any business. Visitors should recognize the product and the benefit within a couple of seconds.' : 'People skim a long line and miss the main point.',
      evidence: unclear ? [['Product words in the headline', '0'], ['Your product', p.product]] : [['Words in the headline', String(n)], ['Guideline', `up to ${max}`]],
      factor: p.audience ? `Audience: ${p.audience}` : undefined, targets: [h.id], patch: p.offer ? [{ op: 'text', el: h.id, value: p.offer }] : [] };
  } },

  { id: 'first-action', name: 'A button is visible without scrolling', weight: 3, on: ['landing', 'product'], run: c => {
    const all = actions(c), view = c.scan.view; if (!all.length || all.some(a => a.y + a.h <= view)) return null;
    const h = h1Of(c), first = all.reduce((a, b) => a.y < b.y ? a : b), text = mainAction(c)?.text ?? SAY[langOf(c.scan)].order;
    const after = main(c).filter(e => e.role === 'text' && h && e.block === h.block && e.y >= h.y + h.h && e.y < view * .8 && words(e.text).length > 3)[0] ?? h ?? main(c)[0];
    return { certainty: 'fact', level: 'high', title: 'There is no button on the first screen', remove: 'A first screen with nothing to click', replace: `The button ${quote(text)} right under the headline`,
      why: 'About 57% of viewing time goes to the first screen. People who are ready to buy should not have to look for a button.',
      evidence: [['Scrolling to the first button', `${num(first.y / view, 1)} screens`]], source: SRC.fold, targets: [after.id], patch: [{ op: 'insert', el: after.id, where: 'after', type: 'button', value: text, like: mainAction(c)?.id }] };
  } },

  { id: 'one-action', name: 'One main action per screen', weight: 2, on: ['landing', 'product', 'cart'], limit: { name: 'Сколько кнопок рядом уже много', unit: 'кнопок', value: 3, min: 2, max: 6, step: 1 }, run: c => {
    const groups = new Map<string, El[]>(); actions(c).filter(a => a.h >= 28 && a.h <= 120 && a.x >= 0 && a.x + a.w <= c.scan.w + 1).forEach(a => { if (!c.scan.els.some(e => e.role === 'input' && e.form && e.form === a.form)) groups.set(a.block, [...(groups.get(a.block) ?? []), a]); });
    for (const g of groups.values()) {
      const near = g.filter(a => Math.abs(a.y - g[0].y) < 320), names = new Set(near.map(a => a.text)); if (names.size < lim(c, 'one-action') || names.size > 6) continue;
      const keep = near.find(a => a.filled && !VAGUE.test(a.text)) ?? near[0], rest = near.filter(a => a !== keep);
      return { certainty: 'inference', level: 'medium', title: `${plural(names.size, 'button', 'buttons')} side by side, and no clear main one`, remove: rest.map(a => quote(a.text)).join(', '), replace: `Keep one button: ${quote(keep.text)}`,
        why: 'With several options, people think about what to click instead of clicking.', evidence: [['Buttons side by side', String(names.size)]], targets: rest.map(a => a.id), frame: [keep.id], patch: rest.map(a => ({ op: 'hide' as const, el: a.id })) };
    }
    return null;
  } },

  { id: 'button-text', name: 'Buttons say what happens next', weight: 2, on: ['landing', 'product', 'cart', 'checkout'], run: c => {
    const a = actions(c).filter(a => VAGUE.test(a.text)).sort((x, y) => +y.filled - +x.filled || +!!y.form - +!!x.form)[0]; if (!a) return null; const near = main(c).filter(e => e.role === 'heading' && e.block === a.block && e.y < a.y).pop()?.text;
    // Куда ведёт «Learn more», знает только хозяин страницы, поэтому готовую надпись не выдумываем.
    if (MORE.test(a.text) && !a.form) return { certainty: 'inference', level: 'low', title: 'The button doesn’t say what people get', remove: quote(a.text), replace: 'Name what opens after the click' + (near ? `, in the words of the heading above it: ${quote(near, 60)}` : ''), why: 'People skim the buttons first. The same “learn more” under every block gives them no reason to click this one.', evidence: [['Button text', a.text], ['Buttons like this', String(actions(c).filter(x => MORE.test(x.text)).length)]], targets: [a.id], patch: [] };
    const text = buttonText(c, a);
    return { certainty: 'inference', level: a.form ? 'high' : 'medium', title: 'The button doesn’t say what people get', remove: quote(a.text), replace: quote(text), why: 'The label describes a chore, not a result. Name what people get after the click.', evidence: [['Button text', a.text]], targets: [a.id], patch: [{ op: 'text', el: a.id, value: text }] };
  } },

  { id: 'price', name: 'The price is shown', weight: 2, on: ['landing', 'product'], run: c => {
    if (MONEY.test(c.scan.text) || FREE.test(c.scan.text)) return null; const p = c.profile, l = load(p), at = mainAction(c); if (!at) return null; const t = priceText(p);
    return { certainty: 'fact', level: 'medium', title: 'The page has no price', remove: 'Silence about the price', replace: t ? `${quote(t)} next to the button` : 'The price or a price range next to the button', why: 'Without a price people assume the worst or go and look for it at a competitor.' + (l !== null && l < 5 ? ' Your price is a small share of income, so there is no reason to hide it.' : ''),
      evidence: [['Prices found', '0']], factor: l !== null ? `Affordability: the price is ${num(l, 1)}% of the segment’s monthly income` : undefined, targets: [at.id], patch: t ? [{ op: 'insert', el: at.id, where: 'before', type: 'price', value: t }] : [] };
  } },

  { id: 'language', name: 'The page is in the buyers’ language', weight: 3, on: ['landing'], run: c => {
    const want = LANG.find(([re]) => re.test(c.profile.language)), have = langOf(c.scan), h = h1Of(c) ?? main(c)[0]; if (!want || want[1] === have || !h) return null;
    return { certainty: 'inference', level: 'high', title: 'The page is not in the buyer’s language', remove: `Text in another language: ${quote(h.text, 60)}`, replace: `The whole page, the form and the emails in ${c.profile.language}`, why: 'In a foreign language people understand the terms less and worry about making a mistake when they pay.', evidence: [['Page language', LANG_NAME[have]], ['Market language', c.profile.language]], factor: `Language and country: ${[c.profile.language, c.profile.country].filter(Boolean).join(', ')}`, targets: [h.id], patch: [] };
  } },

  { id: 'currency', name: 'The price is in the local currency', weight: 2, on: ['landing', 'product', 'cart'], run: c => {
    const mine = coin(c.profile.currency); if (!mine) return null; const e = main(c).find(e => e.role !== 'input' && MONEY.test(e.text) && words(e.text).length < 25); if (!e) return null;
    const there = coin(e.text.match(MONEY)![0]); if (!there || coin(c.scan.text.match(MONEY)?.[0] ?? '') === mine || there === mine) return null;
    return { certainty: 'fact', level: 'high', title: 'The price is in a foreign currency', remove: quote(e.text, 60), replace: `The price in ${c.profile.currency}. Set the amount yourself, we don’t guess the rate`, why: 'People have to convert it and wait to see what the bank really charges.', evidence: [['Currency on the page', there], ['Market currency', c.profile.currency]], factor: c.profile.country ? `Country: ${c.profile.country}` : undefined, targets: [e.id], patch: [] };
  } },

  { id: 'afford', name: 'A high price is made easier', weight: 2, on: ['landing', 'product'], limit: { name: 'С какой доли дохода цена высокая', unit: '%', value: 10, min: 4, max: 30, step: 2 }, run: c => {
    const l = load(c.profile), at = mainAction(c); if (l === null || l < lim(c, 'afford') || !at || /рассрочк|частями|в кредит|installment|pay later|raty|klarna|blik później/i.test(c.scan.text)) return null;
    return { certainty: 'inference', level: l >= 25 ? 'high' : 'medium', title: `The price is ${num(l)}% of monthly income, and nothing softens it`, remove: 'A large amount with no payment options', replace: 'Installments, a smaller package or a trial next to the button. Pick what you can really offer', why: 'For your audience this is a big purchase. Without a way to start small, people put the decision off.', evidence: [['Share of income', `${num(l, 1)}%`], ['Mentions of installments', '0']], factor: `Affordability: ${num(l, 1)}% of the segment’s monthly income`, targets: [at.id], patch: [] };
  } },

  { id: 'trust', name: 'There are reviews or a guarantee', weight: 2, on: ['landing', 'product'], run: c => {
    if (TRUST.test(c.scan.text)) return null; const f = fields(c).find(e => !['checkbox', 'radio'].includes(e.type)), at = by(c, (f ?? mainAction(c))?.block ?? ''); if (!at) return null;
    const head = main(c).find(e => e.block === at.id) ?? main(c)[0];
    return { certainty: 'inference', level: 'medium', title: 'There is no proof from customers', remove: f ? 'Asking for personal details without a single review nearby' : 'An offer without a single review nearby', replace: `One or two real reviews with a name and photo right before ${f ? 'the form' : 'this offer'}`, why: 'People trust another buyer more than the seller’s promises. Next to the decision, a review answers the last doubt.', evidence: [['Reviews, ratings and guarantees', '0']], targets: [head.id], patch: [{ op: 'insert', el: head.id, where: 'before', type: 'placeholder', value: SAY[langOf(c.scan)].review }] };
  } },

  { id: 'form', name: 'The form asks only for what you need', weight: 3, on: ['landing', 'product', 'checkout'], limit: { name: 'Сколько полей ещё не много', unit: 'полей', value: 4, min: 2, max: 8, step: 1 }, run: c => {
    const inputs = fields(c).filter(e => !['checkbox', 'radio'].includes(e.type)); const id = inputs.find(e => e.form)?.form ?? '';
    const f = inputs.filter(e => e.form === id && !['password'].includes(e.type)); const isMail = (e: El) => e.type === 'email' || /mail|почт/i.test(e.name + e.text), isTel = (e: El) => e.type === 'tel' || /телефон|phone|tel/i.test(e.name + e.text), isName = (e: El) => /^(ваше )?((your |first |full )?name|имя|imię)/i.test(e.text) || /^(first.?)?name$/i.test(e.name);
    const extra = c.page === 'checkout' ? f.filter(e => EXTRA.test(e.text + ' ' + e.name)) : f.length > lim(c, 'form') ? f.filter(e => e !== (f.find(isMail) ?? f.find(isTel)) && e !== f.find(isName)) : [];
    if (!extra.length) return null;
    return { certainty: 'inference', level: c.page === 'checkout' ? 'medium' : 'high', title: `The form asks for ${plural(f.length, 'field', 'fields')}, ${f.length - extra.length} would do`, remove: extra.map(e => quote(e.text || e.name)).join(', '), replace: `Keep: ${f.filter(e => !extra.includes(e)).map(e => (e.text || e.name).toLowerCase()).join(', ')}. Ask for the rest after the order`,
      why: 'Every extra field is one more reason to put it off. ' + (c.page === 'checkout' ? 'The average checkout is almost twice as long as it needs to be.' : 'A name and one contact are enough to reply.'), evidence: [['Fields now', String(f.length)], ['Can be removed', String(extra.length)]], source: c.page === 'checkout' ? SRC.fields : undefined, targets: extra.map(e => e.id), frame: around(c, f), patch: extra.map(e => ({ op: 'hide' as const, el: e.id })) };
  } },

  { id: 'account', name: 'People can buy without an account', weight: 3, on: ['checkout'], run: c => {
    const p = main(c).filter(e => e.role === 'input' && e.type === 'password'); if (!p.length) return null;
    return { certainty: 'inference', level: 'high', title: 'People must create a password to order', remove: p.map(e => quote(e.text || 'Password')).join(', '), replace: 'Guest checkout. Offer an account after the payment', why: 'In a Baymard survey, 24% of US shoppers had abandoned a cart within a quarter only because the site made them create an account.', evidence: [['Password fields', String(p.length)]], source: SRC.guest, targets: p.map(e => e.id), frame: around(c, p), patch: p.map(e => ({ op: 'hide' as const, el: e.id })) };
  } },

  { id: 'delivery', name: 'The full price is visible before checkout', weight: 3, on: ['cart', 'product'], run: c => {
    const t = main(c).find(e => e.role === 'text' && /(доставк|shipping|delivery|dostaw).*(рассчит|позже|следующ|при оформлении|calculated|next step|checkout|kolejnym)/i.test(e.text)); if (!t) return null; const say = SAY[langOf(c.scan)].delivery;
    return { certainty: 'fact', level: 'high', title: 'The delivery cost is hidden until the next step', remove: quote(t.text), replace: `${quote(say)}. Fill in your own amounts`, why: 'Unexpected extra costs are the top reason to abandon a cart: 40% of shoppers in a Baymard survey name them.', evidence: [['Delivery cost in the cart', 'not shown']], source: SRC.cart, targets: [t.id], patch: [{ op: 'text', el: t.id, value: say }, { op: 'style', el: t.id, css: { color: t.color, 'font-weight': '600' } }] };
  } },

  { id: 'promo', name: 'The promo code doesn’t distract from paying', weight: 1, on: ['cart', 'checkout'], run: c => {
    const i = main(c).find(e => e.role === 'input' && /промокод|купон|promo|coupon|rabat/i.test(e.text + e.name)); if (!i) return null; const say = SAY[langOf(c.scan)].promo;
    return { certainty: 'hypothesis', level: 'low', title: 'The promo code field sends people hunting for a discount', remove: 'The open promo code field', replace: `A small ${quote(say)} link that opens the field on click`, why: 'An empty field hints that someone else pays less. Some people will leave to look for a code and may not come back.', evidence: [['Promo code field', 'always open']], targets: [i.id], patch: [{ op: 'insert', el: i.id, where: 'before', type: 'note', value: say }, { op: 'hide', el: i.id }] };
  } },

  { id: 'urgency', name: 'No doubtful urgency', weight: 2, on: ['landing', 'product', 'cart', 'checkout'], run: c => {
    const t = main(c).filter(e => (e.role === 'text' || e.role === 'heading') && URGENT.test(e.text) && words(e.text).length < 25); if (!t.length) return null;
    return { certainty: 'hypothesis', level: 'medium', title: 'The urgency looks made up', remove: t.slice(0, 2).map(e => quote(e.text)).join(', '), replace: 'A real date and reason, such as “We take orders until Friday”. If there is no deadline, say nothing', why: 'We can’t check whether it is true. If the stock count or the timer is fake, it is a banned practice in the EU, and buyers stop believing the rest of the page too.', evidence: [['Found', quote(t[0].text, 60)]], source: SRC.urgency, targets: t.map(e => e.id), patch: t.map(e => ({ op: 'hide' as const, el: e.id })) };
  } },

  { id: 'wall', name: 'The text is easy to skim', weight: 1, on: ['landing', 'product'], limit: { name: 'Самый длинный абзац', unit: 'слов', value: 45, min: 25, max: 90, step: 5 }, run: c => {
    const max = lim(c, 'wall'), t = main(c).filter(e => e.role === 'text' && words(e.text).length > max).sort((a, b) => b.text.length - a.text.length)[0]; if (!t) return null;
    const items = (t.text.match(/[^.!?]+[.!?]?/g) ?? []).map(s => s.trim()).filter(s => words(s).length > 2), short = [...items].sort((a, b) => a.length - b.length).slice(0, 4), list = items.filter(s => short.includes(s)).map(s => s.replace(/\.$/, ''));
    return { certainty: 'inference', level: 'low', title: 'The key points are buried in a long paragraph', remove: `A wall of text: ${quote(t.text, 70)}`, replace: list.length > 1 ? `${plural(list.length, 'short point', 'short points')} from your own text` : 'Three or four short points', why: 'On a phone this paragraph fills almost the whole screen. People scroll past it and your arguments go unread.', evidence: [['Words in a row', String(words(t.text).length)], ['Guideline', `up to ${max}`]], targets: [t.id], patch: list.length > 1 ? [{ op: 'list', el: t.id, items: list }] : [] };
  } },

  { id: 'contrast', name: 'The text is easy to see', weight: 2, on: ['landing', 'product', 'cart', 'checkout', 'quiz'], limit: { name: 'С какой доли нормы WCAG текст бледный', unit: '%', value: 92, min: 60, max: 100, step: 4 }, run: c => {
    const part = lim(c, 'contrast') / 100, need = (e: El) => e.size >= 24 || (e.size >= 18.7 && e.weight >= 700) ? 3 : 4.5;
    const bad = c.scan.els.filter(e => !e.fixed && e.role !== 'image' && e.role !== 'input' && e.text && e.contrast !== null && e.contrast < need(e) * part); if (!bad.length) return null;
    const worth = (e: El) => (need(e) / (e.contrast ?? 21) - 1) * 4 + (e.role === 'action' ? 1 : 0) + (MONEY.test(e.text) ? 2 : 0) + (e.nav ? -3 : 0), top = [...bad].sort((a, b) => worth(b) - worth(a))[0];
    const group = bad.filter(e => e.block === top.block && Math.abs(e.y - top.y) < 560).slice(0, 14);
    const fix = (e: El): Op => ({ op: 'style', el: e.id, css: e.role === 'action' && e.filled ? (lightBg(e.bg) ? { color: '#111111' } : { color: '#ffffff', 'background-color': '#1d1d1d' }) : { color: lightBg(e.bg) ? '#2b2b2b' : '#ffffff' } });
    return { certainty: 'fact', level: top.nav ? 'low' : (top.role === 'action' || MONEY.test(top.text)) && (top.contrast ?? 21) < 3 ? 'high' : 'medium', title: top.nav ? 'Menu or footer text is hard to read' : top.role === 'action' ? 'The button text is hard to read' : (top.contrast ?? 21) < 2 ? 'Important text is almost invisible' : 'Pale text is hard to read', remove: `The pale color ${top.color} on ${top.bg}`, replace: `${lightBg(top.bg) ? 'Dark' : 'Light'} text with a contrast of at least ${num(need(top), 1)}`, why: 'In sunlight or on an old phone this text disappears. People miss the terms or think you are hiding them.', evidence: [['Contrast', num(top.contrast ?? 0, 1)], ['Standard', `at least ${num(need(top), 1)}`], ['Places like this', String(bad.length)]], source: SRC.contrast, targets: group.map(e => e.id), patch: group.map(fix) };
  } },

  { id: 'tap', name: 'Buttons are easy to tap', weight: 1, on: ['landing', 'product', 'cart', 'checkout', 'quiz'], limit: { name: 'Самая низкая удобная кнопка', unit: 'px', value: 40, min: 24, max: 48, step: 2 }, run: c => {
    if (c.device !== 'phone') return null; const bad = actions(c).filter(a => a.h < lim(c, 'tap')); if (!bad.length) return null; const low = bad.reduce((a, b) => a.h < b.h ? a : b), group = bad.filter(a => a.block === low.block && Math.abs(a.y - low.y) < 300).slice(0, 6);
    return { certainty: 'fact', level: low.h < 24 ? 'medium' : 'low', title: 'The button is hard to tap', remove: `A height of ${low.h} px`, replace: 'A height of at least 44 px and space between buttons', why: 'Missed taps annoy people and open the wrong page. 24 px is the minimum in the standard, 44 px is its stricter level.', evidence: [['Height', `${low.h} px`], ['Buttons like this', String(bad.length)]], source: SRC.target, targets: group.map(a => a.id), patch: group.map(a => ({ op: 'style' as const, el: a.id, css: { 'min-height': '48px', padding: '12px 20px', 'box-sizing': 'border-box', 'font-size': `${Math.max(16, a.size)}px`, display: 'inline-flex', 'align-items': 'center', 'justify-content': 'center' } })) };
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
/** Названия для админки: она на русском, а клиент видит английские названия из правил. */
const RU: Record<string, string> = {
  'overlay': 'Ничего не закрывает страницу',
  'headline': 'Заголовок объясняет, что вы продаёте',
  'first-action': 'Кнопка видна без прокрутки',
  'one-action': 'На экране один главный призыв',
  'button-text': 'Кнопки говорят, что будет дальше',
  'price': 'Цена указана',
  'language': 'Язык страницы совпадает с языком рынка',
  'currency': 'Цена в валюте рынка',
  'afford': 'Высокая цена объяснена',
  'trust': 'Есть отзывы или гарантия',
  'form': 'Форма просит только нужное',
  'account': 'Можно купить без регистрации',
  'delivery': 'Полная цена видна до оформления',
  'promo': 'Промокод не отвлекает от оплаты',
  'urgency': 'Нет сомнительной срочности',
  'wall': 'Текст легко пробежать глазами',
  'contrast': 'Текст хорошо видно',
  'tap': 'По кнопкам легко попасть пальцем'
};
export const ALL_RULES: { id: string; name: string; limit?: Limit }[] = [...RULES.map(r => ({ ...r, name: RU[r.id] })), ...EXTRA_RULES];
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
  if (/корзин|\bcart\b|\bbasket\b|koszyk/i.test(t)) return 'cart';
  if (/оформлен|checkout|оплат|zamówieni|płatno/i.test(t) || s.els.some(e => e.role === 'input' && e.type !== 'email' && /адрес|(?<!mail.?)address|индекс|\bzip\b|card.?number|номер карты/i.test(`${e.name} ${e.text}`))) return 'checkout';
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
  return { rule: 'promise', by: 'rule', certainty: 'hypothesis', level: 'medium', title: 'The page doesn’t continue what the button promised', remove: quote(h.text), replace: `A headline in the button’s own words: ${quote(a.text)}`, why: `People clicked ${quote(a.text)} and saw ${quote(h.text)}. A second of “am I in the right place?” can cost you some of them.`, evidence: [['Button on the previous step', a.text], ['Words in common', '0']], targets: [h.id], patch: [{ op: 'text', el: h.id, value: a.text }] };
}
