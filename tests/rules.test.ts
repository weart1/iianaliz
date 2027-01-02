import { describe, expect, it } from 'vitest';
import type { El, Profile, Scan } from '../src/engine/types';
import { runRules, mismatch, pageOf, type Page } from '../src/engine/rules';
import { quizRules, type Step } from '../src/engine/quiz';
import { drops, gain, worstStep } from '../src/engine/funnel';
import { vet } from '../src/engine/ai';
import { remap } from '../src/engine/analyze';
import { cash, langOf, topicOf, twin } from '../src/engine/words';
import { plural } from '../src/ui/ru';
import { allowed, openIp, parseUrl } from '../src/engine/safety';
import { DEMO_PROFILE as DEMO } from '../src/engine/demo';

// Страницы здесь русские: движок разбирает их так же, как английские и польские.
const DEMO_PROFILE: Profile = { ...DEMO, product: 'Кофе в зёрнах по подписке', offer: 'Свежий кофе в зёрнах каждый месяц: обжариваем в день отправки', country: 'Poland', language: 'Russian', price: 89, period: 'в месяц', currency: 'zł', income: 6200 };
let n = 0;
const el = (p: Partial<El>): El => ({ id: `e${++n}`, block: 'b1', tag: 'p', text: 'Текст', size: 16, weight: 400, role: 'text', contrast: 12, color: '#111111', bg: '#ffffff', filled: false, type: '', name: '', required: false, form: '', nav: false, fixed: false, x: 0, y: 0, w: 300, h: 40, ...p });
const page = (els: El[], p: Partial<Scan> = {}): Scan => ({ w: 390, h: 2000, view: 780, title: '', text: els.map(e => e.text).join(' '), blocks: [{ id: 'b1', tag: 'section', name: 'Блок', text: '', x: 0, y: 0, w: 390, h: 2000 }], els, overlay: null, progress: false, ...p });
const good = () => [el({ role: 'h1', text: 'Свежий кофе в зёрнах по подписке' }), el({ y: 80, text: 'Отзывы: рейтинг 4,8. Цена 89 zł в месяц' }), el({ role: 'action', text: 'Выбрать кофе', y: 200, h: 48, filled: true })];
const rules = (s: Scan, profile: Profile = DEMO_PROFILE, p: Page = 'landing') => runRules({ scan: s, profile, device: 'phone', page: p }).drafts.map(d => d.rule);

describe('лендинг', () => {
  it('к хорошей странице нет замечаний', () => expect(rules(page(good()))).toEqual([]));
  it('не путает поиск с формой, а бесплатный товар с тем, у которого спрятали цену', () => {
    const [h, , a] = good(), search = el({ role: 'input', type: 'text', name: 'q', text: 'Поиск' });
    expect(rules(page([h, el({ text: 'Цена 89 zł' }), search]))).not.toContain('trust');
    expect(rules(page([h, el({ text: 'Отзывы. Всё бесплатно' }), a]))).not.toContain('price'); expect(rules(page([h, el({ text: 'Отзывы. Бесплатная доставка' }), a]))).toContain('price');
  });
  it('каждая проверка срабатывает на своём примере', () => {
    const g = good, cases: [string, Scan, Partial<Profile>?, Page?][] = [
      ['headline', page([el({ role: 'h1', text: 'Мир начинается иначе' }), ...g().slice(1)])],
      ['first-action', page([...g().slice(0, 2), el({ role: 'action', text: 'Выбрать кофе', y: 1500, h: 48, filled: true })])],
      ['price', page([g()[0], el({ text: 'Отзывы покупателей' }), g()[2]])],
      ['trust', page([g()[0], el({ text: 'Цена 89 zł' }), g()[2]])],
      ['button-text', page([...g(), el({ role: 'action', text: 'Отправить', y: 900, h: 48 })])],
      ['one-action', page([...g(), el({ role: 'action', text: 'Каталог', y: 260, h: 48 }), el({ role: 'action', text: 'Блог', y: 320, h: 48 })])],
      ['contrast', page([...g(), el({ text: 'Бледно', contrast: 2 })])],
      ['tap', page([...g(), el({ role: 'action', text: 'Молотый', y: 900, h: 26 })])],
      ['urgency', page([...g(), el({ text: 'Осталось всего 3 набора!' })])],
      ['wall', page([...g(), el({ text: 'Очень длинное предложение про кофе. '.repeat(14) })])],
      ['form', page([...g(), ...['Имя', 'Почта', 'Телефон', 'Компания', 'Должность'].map((text, i) => el({ role: 'input', text, form: 'f1', y: 1000 + i * 60, type: text === 'Почта' ? 'email' : 'text' }))])],
      ['overlay', page(g(), { overlay: 'o1' })],
      ['language', page([el({ role: 'h1', text: 'Fresh coffee beans every month' })]), { product: '' }],
      ['currency', page(g()), { currency: '₽' }],
      ['afford', page(g()), { price: 2000 }],
      ['account', page([...g(), el({ role: 'input', type: 'password', text: 'Пароль', form: 'f1' })]), {}, 'checkout'],
      ['delivery', page([...g(), el({ text: 'Доставка рассчитывается на следующем шаге' })]), {}, 'cart'],
      ['promo', page([...g(), el({ role: 'input', text: 'Промокод' })]), {}, 'cart']
    ];
    for (const [rule, s, p, kind] of cases) expect(rules(s, { ...DEMO_PROFILE, ...p }, kind), rule).toContain(rule);
  });
  it('без профиля рынка ничего не выдумывает', () => {
    const none = Object.fromEntries(Object.keys(DEMO_PROFILE).map(k => [k, k === 'price' || k === 'income' ? null : ''])) as unknown as Profile;
    expect(rules(page(good()), none)).toEqual([]);
    const d = runRules({ scan: page([el({ role: 'h1', text: 'Кофе' }), good()[2]]), profile: none, device: 'phone', page: 'landing' }).drafts.find(d => d.rule === 'price')!; expect(d.patch).toEqual([]);
  });
  it('отзывы предлагает только как пустое место', () => {
    const d = runRules({ scan: page([good()[0], good()[2]]), profile: DEMO_PROFILE, device: 'phone', page: 'landing' }).drafts.find(d => d.rule === 'trust')!;
    expect(d.patch).toMatchObject([{ op: 'insert', type: 'placeholder' }]);
  });
  it('узнаёт корзину и оформление', () => { expect(pageOf(page([], { title: 'Корзина' }), false)).toBe('cart'); expect(pageOf(page([], { title: 'Оформление заказа' }), false)).toBe('checkout'); });
  it('видит, что страница не продолжает кнопку', () => {
    const at = (els: El[]) => ({ scan: page(els), profile: DEMO_PROFILE, device: 'phone' as const, page: 'product' as const });
    expect(mismatch(at(good()), at([el({ role: 'h1', text: 'Каталог продукции' })]))?.rule).toBe('promise');
    expect(mismatch(at(good()), at([el({ role: 'h1', text: 'Выберите кофе' })]))).toBeNull();
  });
});

describe('квиз', () => {
  const step = (text: string, options = ['Да', 'Нет'], role: Step['role'] = 'question', extra: El[] = []): Step => { const o = options.map(t => el({ role: 'action', text: t, h: 50 })); return { scan: page([el({ role: 'heading', text }), ...o, ...extra]), options: o.map(e => ({ id: e.id, text: e.text })), role }; };
  it('находит повтор, личный вопрос, длинный список и контакты до результата', () => {
    const { drafts } = quizRules([step('Как вы варите кофе?', '123456789'.split('')), step('Сколько чашек кофе вы пьёте в день?'), step('Какой у вас доход?'), step('Сколько чашек кофе обычно пьёте за день?'), step('Оставьте контакты', ['Отправить'], 'contact', [el({ role: 'input', type: 'email', text: 'Почта' })])], DEMO_PROFILE);
    expect(drafts.map(d => `${d.at}:${d.draft.rule}`).sort()).toEqual(['0:quiz-options', '1:quiz-progress', '2:quiz-private', '3:quiz-twins', '4:quiz-contact']);
    expect(drafts.find(d => d.draft.rule === 'quiz-twins')!.draft.skipTo).toBe(4);
  });
  it('общая тема квиза не делает вопросы повторами', () => {
    const q = ['Как вы завариваете кофе?', 'Пьёте кофе с молоком?', 'Сколько чашек кофе вы пьёте в день?', 'Сколько чашек кофе обычно пьёте за день?'], t = topicOf(q);
    expect(twin(q[1], q[2], t)).toBe(false); expect(twin(q[3], q[2], t)).toBe(true);
  });
  it('не рисует правку, если при втором проходе показали другой экран', () => {
    const a = step('Первый вопрос'), d = quizRules([a, step('Второй вопрос')], DEMO_PROFILE).drafts[0].draft, own = { ...d, targets: [a.scan.els[0].id], patch: [] };
    expect(remap(own, a, step('Первый вопрос'))).not.toBeNull(); expect(remap(own, a, step('Совсем другое'))).toBeNull();
  });
});

describe('воронка', () => {
  it('считает потери и слабый шаг', () => { const v = [5200, 2340, 610, 128, 47]; expect(drops(v)[0]).toMatchObject({ lost: 2860 }); expect(worstStep(v)?.at).toBe(2); expect(Math.round(gain(v, 2)!)).toBe(18); });
  it('не считает там, где чисел нет, мало или стало больше', () => { expect(worstStep([null, 100])).toBeNull(); expect(worstStep([20, 1])).toBeNull(); expect(drops([100, 150])).toEqual([null]); expect(gain([100, 0], 0)).toBeNull(); });
});

describe('ответ Claude', () => {
  const s = page([el({ id: 'x1', role: 'h1', text: 'Кофе для дома' })]), a = { element: 'x1', certainty: 'inference' as const, level: 'high' as const, title: 'т', quote: 'Кофе для дома', new_text: 'Кофе в зёрнах для дома', why: 'п', factor: 'none' as const };
  it('пропускает совет с дословной цитатой', () => expect(vet([a], s, DEMO_PROFILE)).toHaveLength(1));
  it('отбрасывает чужой элемент, неверную цитату и новые числа', () => expect(vet([{ ...a, element: 'нет' }, { ...a, quote: 'Чай' }, { ...a, new_text: 'Скидка 30% на кофе' }], s, DEMO_PROFILE)).toEqual([]));
  it('разрешает числа из профиля', () => expect(vet([{ ...a, new_text: 'Кофе для дома, 89 zł' }], s, DEMO_PROFILE)).toHaveLength(1));
});

describe('адреса', () => {
  it('не пускает во внутреннюю сеть', async () => {
    for (const u of ['http://127.0.0.1', 'http://localhost', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/', 'http://0x7f.1/', 'file:///etc/passwd', 'https://a:b@example.com', 'https://example.com:8080', 'http://db.internal', 'ftp://example.com']) { expect(() => parseUrl(u), u).toThrow(); expect(await allowed(u), u).toBe(false); }
    for (const ip of ['10.1.2.3', '192.168.0.1', '172.20.0.1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1']) expect(openIp(ip), ip).toBe(false);
    expect(openIp('93.184.216.34')).toBe(true);
  });
  it('понимает адрес без https', () => expect(parseUrl('example.com/page').href).toBe('https://example.com/page'));
});
it('склоняет числа', () => expect([1, 2, 5, 11, 21, 112].map(n => plural(n, 'поле', 'поля', 'полей'))).toEqual(['1 поле', '2 поля', '5 полей', '11 полей', '21 поле', '112 полей']));
it('ставит знак валюты там, где его ждут', () => expect([cash(24, '$'), cash(1249.5, '€'), cash(89, 'zł'), cash(20, 'CA$'), cash(5, 'SEK')]).toEqual(['$24', '€1,249.50', '89 zł', 'CA$20', '5 SEK']));
it('одно русское слово в меню языков не делает страницу русской, а почта в подвале не оформление заказа', () => {
  expect(langOf(page([el({ text: 'Learn a language for free with short lessons every day' }), el({ text: 'Русский' })]))).toBe('en');
  expect(pageOf(page([el({ role: 'input', type: 'email', text: 'Email address' })]), true)).toBe('landing');
});
