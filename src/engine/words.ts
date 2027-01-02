import type { Profile, Scan } from './types';

export const num = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d });
export const plural = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;
/** Знак $, € или £ стоит перед суммой, остальные обозначения после. */
export const cash = (n: number, cur: string) => { const s = Number.isInteger(n) ? num(n) : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return /^(\p{Lu}{0,2}\$|[€£¥₹₩₪₦₱₫฿₺])$/u.test(cur) ? cur + s : [s, cur].filter(Boolean).join(' '); };
export const words = (s: string) => s.split(/\s+/).filter(w => /[\p{L}\d]/u.test(w));
export const quote = (s: string, max = 90) => `“${s.length > max ? s.slice(0, max).replace(/\s+\S*$/, '') + '…' : s}”`;

const STOP = new Set('want need like make хотите нужно можете этот эта это как для что или при без над под все ваш ваша ваше наш наша каждый каждая каждые который чтобы every each where what when which many much does will about usually have with your this that from каждую'.split(' '));
const stems = (s: string) => [...new Set((s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter(w => !STOP.has(w)).map(w => w.slice(0, Math.max(4, Math.min(5, w.length - 1)))))];
export const overlap = (a: string, b: string) => { const x = stems(b); return stems(a).filter(w => x.some(v => v.startsWith(w) || w.startsWith(v))).length; };
/** Похожесть вопросов без слов темы: в квизе про кофе слово «кофе» есть почти везде и ничего не значит. */
export function twin(a: string, b: string, topic: Set<string>) {
  const x = stems(a).filter(w => !topic.has(w)), y = stems(b).filter(w => !topic.has(w)), both = x.filter(w => y.includes(w)).length;
  return x.length > 1 && y.length > 1 && both / x.length >= .6 && both / y.length >= .6;
}
export function topicOf(all: string[]) { const n = new Map<string, number>(); all.forEach(t => stems(t).forEach(w => n.set(w, (n.get(w) ?? 0) + 1))); return new Set([...n].filter(([, c]) => c > 2 && c > all.length * .4).map(([w]) => w)); }
export const similar = (a: string, b: string) => { const x = stems(a); return x.length ? overlap(a, b) / x.length : 0; };

export type Lang = 'ru' | 'en' | 'pl';
/** Считаем долю букв: одно слово «Русский» в меню языков ещё не делает страницу русской. */
export const langOf = (s: Pick<Scan, 'text'>): Lang => { const n = (r: RegExp) => s.text.match(r)?.length ?? 0, all = n(/\p{L}/gu) || 1; return n(/[а-яё]/gi) / all > .3 ? 'ru' : n(/[ąęłńśźż]/gi) / all > .01 ? 'pl' : 'en'; };

/** Тексты, которые движок вставляет в копию страницы. Пишутся на языке самой страницы. */
export const SAY: Record<Lang, Record<string, string>> = {
  ru: { order: 'Оформить заказ', result: 'Показать результат', other: 'Другое', back: '← Назад', question: 'Вопрос', of: 'из', count: 'Вопросов:',
    contact: 'Результат уже готов и откроется сразу. Почта нужна, только чтобы прислать вам копию.', review: 'Место для настоящего отзыва: имя, фото и что изменилось после покупки',
    why: 'Зачем спрашиваем: ответ меняет подбор. Можно пропустить.', time: 'и вы увидите результат', delivery: 'Доставка: [сумма]. Итого к оплате: [сумма]', promo: 'Есть промокод?' },
  en: { order: 'Place order', result: 'Show my result', other: 'Other', back: '← Back', question: 'Question', of: 'of', count: 'Questions:',
    contact: 'Your result is ready and opens right away. We only need your email to send you a copy.', review: 'Place for a real review: name, photo and what changed after buying',
    why: 'Why we ask: your answer changes the match. You can skip it.', time: 'and you will see your result', delivery: 'Delivery: [amount]. Total: [amount]', promo: 'Have a promo code?' },
  pl: { order: 'Złóż zamówienie', result: 'Pokaż wynik', other: 'Inne', back: '← Wstecz', question: 'Pytanie', of: 'z', count: 'Pytań:',
    contact: 'Wynik jest gotowy i otworzy się od razu. E-mail służy tylko do wysłania kopii.', review: 'Miejsce na prawdziwą opinię: imię, zdjęcie i co się zmieniło po zakupie',
    why: 'Dlaczego pytamy: odpowiedź zmienia dobór. Możesz pominąć.', time: 'i zobaczysz wynik', delivery: 'Dostawa: [kwota]. Razem: [kwota]', promo: 'Masz kod rabatowy?' }
};

/** Доля месячного дохода, которую занимает цена. */
export const load = (p: Profile) => p.price && p.income ? p.price / p.income * 100 : null;
export const priceText = (p: Profile) => p.price ? [cash(p.price, p.currency), p.period].filter(Boolean).join(' ') : '';
