/** once: страницы даются один раз, а не каждый месяц. queue: сколько анализов можно запустить сразу. first: анализы идут первыми в очереди.
 * day: сколько своих анализов можно запустить за сутки. usd: предел расхода на Claude за тот же срок, что и страницы; обычная работа до него не доходит, он защищает от злоупотреблений. */
/** price: запасная цена. Когда подключён Stripe, на сайте и в кабинете показываем цену оттуда. */
export type PlanId = 'free' | 'starter' | 'pro' | 'elite';
export type Plan = { id: PlanId; name: string; price: number; products: number; pages: number; queue: number; day: number; usd: number; once?: boolean; first?: boolean };
export const PLANS: Record<PlanId, Plan> = {
  free: { id: 'free', name: 'Free', price: 0, products: 1, pages: 3, queue: 2, day: 5, usd: 1.5, once: true },
  starter: { id: 'starter', name: 'Starter', price: 29, products: 1, pages: 20, queue: 3, day: 10, usd: 8 },
  pro: { id: 'pro', name: 'Pro', price: 49.99, products: 3, pages: 60, queue: 5, day: 25, usd: 20 },
  elite: { id: 'elite', name: 'Elite', price: 249, products: 20, pages: 500, queue: 20, day: 100, usd: 120, first: true }
};
export const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
