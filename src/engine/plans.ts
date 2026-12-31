/** once: страницы даются один раз, а не каждый месяц. queue: сколько анализов можно запустить сразу. first: анализы идут первыми в очереди. */
export type PlanId = 'free' | 'starter' | 'pro' | 'elite';
export type Plan = { id: PlanId; name: string; price: number; products: number; pages: number; queue: number; once?: boolean; first?: boolean };
export const PLANS: Record<PlanId, Plan> = {
  free: { id: 'free', name: 'Free', price: 0, products: 1, pages: 3, queue: 2, once: true },
  starter: { id: 'starter', name: 'Starter', price: 29, products: 1, pages: 20, queue: 3 },
  pro: { id: 'pro', name: 'Pro', price: 49, products: 3, pages: 60, queue: 5 },
  elite: { id: 'elite', name: 'Elite', price: 249, products: 20, pages: 500, queue: 20, first: true }
};
