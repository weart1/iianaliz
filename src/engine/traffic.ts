import type { Device, PageStat, Traffic } from './types';
import { num } from './words';

export const SERVICES = { posthog: 'PostHog', ga4: 'Google Analytics', plausible: 'Plausible' } as const;
/** Меньше этого числа людей выводы не делаем. */
export const ENOUGH = 30;
export const share = (p: PageStat, d: Device) => { const all = p.phone + p.desktop; return all ? (d === 'phone' ? p.phone : p.desktop) / all : null; };
/** До какой доли страницы обычно докручивают. Пусто, если людей мало или сервис этого не знает. */
export const depthOf = (p: PageStat | null | undefined) => p && p.visitors >= ENOUGH ? p.depth : null;

/** Что цифры значат для разбора. below: сколько советов стоит ниже места, до которого обычно докручивают. */
export function trafficLines(p: PageStat, device: Device, below: number): string[] {
  if (p.visitors < ENOUGH) return ['Посетителей пока мало, поэтому выводов по этим цифрам не делаем.'];
  const out: string[] = [], other: Device = device === 'phone' ? 'desktop' : 'phone', s = share(p, other), d = depthOf(p);
  if (s !== null && s >= .6) out.push(`${num(s * 100)}% посетителей заходят ${other === 'phone' ? 'с телефона, а разобран вид на компьютере' : 'с компьютера, а разобран вид на телефоне'}. Запустите анализ и для них.`);
  if (d !== null && d < .85) out.push(`Обычно докручивают до ${num(d * 100)}% страницы. Самое важное держите выше.${below ? ` Советов ниже этого места: ${below}.` : ''}`);
  return out;
}
/** Если человек не вписал ни одного числа, берём все из аналитики. Свои и чужие числа не смешиваем. */
export const fill = <T extends { visits: number | null }>(steps: T[], t: Traffic | null): T[] => !t || steps.some(s => s.visits !== null) ? steps : steps.map((s, i) => ({ ...s, visits: t.pages[i]?.visitors ?? null }));
