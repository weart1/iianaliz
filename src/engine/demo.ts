import type { Kind, Profile, RunInput } from './types';
import { DEMO_HOST } from './safety';

const at = (f: string) => `https://${DEMO_HOST}/${f}.html`;
/** Учебные разборы. Бренд, цены и посещаемость выдуманы. */
export const DEMO_PROFILE: Profile = { name: 'Норд Кофе (учебный пример)', product: 'Кофе в зёрнах по подписке', offer: 'Свежий кофе в зёрнах каждый месяц: обжариваем в день отправки', country: 'Польша', language: 'Русский', audience: 'работают из дома, пьют 2–3 чашки в день', price: 89, period: 'в месяц', currency: 'zł', income: 6200, culture: 'пик подарков перед Рождеством' };
export const DEMOS: Record<Kind, RunInput> = {
  landing: { kind: 'landing', device: 'phone', title: 'Лендинг «Норд Кофе»', steps: [{ title: 'Лендинг', url: at('landing'), visits: null }] },
  quiz: { kind: 'quiz', device: 'phone', title: 'Квиз «Подбор кофе»', steps: [{ title: 'Квиз', url: at('quiz'), visits: null }] },
  funnel: { kind: 'funnel', device: 'phone', title: 'Воронка «Норд Кофе»', about: 'Люди приходят из рекламы на лендинг, выбирают кофе в каталоге и оформляют подписку. Главная цель: первая оплата. Промокод рассылаем только подписчикам в письмах.', steps: [{ title: 'Лендинг', url: at('landing'), visits: 5200 }, { title: 'Каталог', url: at('product'), visits: 2340 }, { title: 'Корзина', url: at('cart'), visits: 610 }, { title: 'Оформление', url: at('checkout'), visits: 128 }, { title: 'Заказ', url: '', visits: 47 }] }
};
