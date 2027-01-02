import type { PageKind, Profile, RunInput } from './types';
import { DEMO_HOST } from './safety';

const at = (f: string) => `https://${DEMO_HOST}/${f}.html`;
/** Учебные разборы. Бренд, цены и посещаемость выдуманы. */
export const DEMO_PROFILE: Profile = { name: 'Nord Coffee (sample)', product: 'Coffee beans by subscription', offer: 'Fresh coffee beans every month, roasted the day we ship', country: 'United States', language: 'English', audience: 'work from home, drink 2–3 cups a day', price: 24, period: 'per month', currency: '$', income: 5200, culture: 'gift season before Christmas' };
export const DEMOS: Record<PageKind, RunInput> = {
  landing: { kind: 'landing', device: 'phone', title: 'Nord Coffee landing page', steps: [{ title: 'Landing page', url: at('landing'), visits: null }] },
  quiz: { kind: 'quiz', device: 'phone', title: 'Coffee match quiz', steps: [{ title: 'Quiz', url: at('quiz'), visits: null }] },
  funnel: { kind: 'funnel', device: 'phone', title: 'Nord Coffee funnel', about: 'People come from ads to the landing page, choose a coffee in the catalog and subscribe. The main goal is the first payment. We send promo codes only to newsletter subscribers.', steps: [{ title: 'Landing page', url: at('landing'), visits: 5200 }, { title: 'Catalog', url: at('product'), visits: 2340 }, { title: 'Cart', url: at('cart'), visits: 610 }, { title: 'Checkout', url: at('checkout'), visits: 128 }, { title: 'Order', url: '', visits: 47 }] }
};
