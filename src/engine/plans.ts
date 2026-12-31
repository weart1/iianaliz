/** once: страницы даются один раз, а не каждый месяц. */
export type PlanId = 'free' | 'starter' | 'pro' | 'elite';
export type Plan = { id: PlanId; name: string; price: number; products: number; pages: number; once?: boolean };
export const PLANS: Record<PlanId, Plan> = {
  free: { id: 'free', name: 'Free', price: 0, products: 1, pages: 3, once: true },
  starter: { id: 'starter', name: 'Starter', price: 29, products: 1, pages: 20 },
  pro: { id: 'pro', name: 'Pro', price: 49, products: 3, pages: 60 },
  elite: { id: 'elite', name: 'Elite', price: 249, products: 20, pages: 500 }
};
