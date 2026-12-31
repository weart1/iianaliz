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
  if (p.visitors < ENOUGH) return ['Too few visitors so far, so we draw no conclusions from these numbers.'];
  const out: string[] = [], other: Device = device === 'phone' ? 'desktop' : 'phone', s = share(p, other), d = depthOf(p);
  if (s !== null && s >= .6) out.push(`${num(s * 100)}% of visitors come ${other === 'phone' ? 'from a phone, but this analysis covers the desktop view' : 'from a desktop, but this analysis covers the phone view'}. Run one for them too.`);
  if (d !== null && d < .85) out.push(`People usually scroll to ${num(d * 100)}% of the page. Keep what matters above that.${below ? ` Suggestions below that point: ${below}.` : ''}`);
  return out;
}
/** Если человек не вписал ни одного числа, берём все из аналитики. Свои и чужие числа не смешиваем. */
export const fill = <T extends { visits: number | null }>(steps: T[], t: Traffic | null): T[] => !t || steps.some(s => s.visits !== null) ? steps : steps.map((s, i) => ({ ...s, visits: t.pages[i]?.visitors ?? null }));
