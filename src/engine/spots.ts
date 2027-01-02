import type { Dest, Mark, Spot, Thread } from './types';

/** Форма и запас по краям взяты из требований площадок к рекламе. safe: доли сверху и снизу, где лежат кнопки приложения. */
export const SPOTS: Record<Spot, { name: string; ratios: number[]; shape: string; min: number; phone: boolean; safe?: [number, number] }> = {
  feed: { name: 'Instagram and Facebook feed', ratios: [1, .8], shape: '4:5 or 1:1, for example 1080 × 1350 px', min: 1080, phone: true },
  story: { name: 'Stories, Reels and TikTok', ratios: [9 / 16], shape: '9:16, for example 1080 × 1920 px', min: 1080, phone: true, safe: [.14, .2] },
  youtube: { name: 'YouTube', ratios: [16 / 9], shape: '16:9, for example 1920 × 1080 px', min: 720, phone: false },
  display: { name: 'Google Display', ratios: [1.91, 1], shape: '1.91:1 or 1:1, for example 1200 × 628 px', min: 600, phone: false }
};
/** Сколько знаков видно без нажатия «ещё». Взято из рекомендаций площадок, headline 0: отдельного заголовка нет. */
export const COPY: Record<Spot, { headline: number; text: number }> = { feed: { headline: 27, text: 125 }, story: { headline: 0, text: 100 }, youtube: { headline: 30, text: 90 }, display: { headline: 30, text: 90 } };
export const AGES = ['18–24', '25–34', '35–44', '45–54', '55–64', '65+'];
export const SPEND = ['Budget', 'Middle', 'Upper middle', 'High'];
export const GENDER = ['Mostly women', 'More women', 'Women and men equally', 'More men', 'Mostly men'];
export const FIT = ['Not for them', 'Weak', 'Good', 'Best fit'];
export const MARKS = { attention: 'Stops the scroll', clarity: 'The offer is clear', product: 'You see what is sold', reason: 'A reason to want it', trust: 'Easy to believe', action: 'Clear next step' };
/** Средняя из шести оценок, приведённая к ста. */
export const score = (m: Mark[]) => Math.round(m.reduce((s, x) => s + x.value, 0) / Math.max(1, m.length) * 20);
/** Средняя связь между рекламой и страницей, приведённая к ста. Связи без оценки не считаем. */
export const together = (t: Thread[]) => { const v = t.filter(x => x.value); return v.length ? Math.round(v.reduce((s, x) => s + x.value, 0) / v.length * 20) : 0; };
export const DEST_NAME: Record<Dest, string> = { landing: 'Landing page', quiz: 'Quiz', onboarding: 'Onboarding' };
/** «25–54» из соседних подходящих групп. */
export function ageText(fit: number[]) {
  const top = Math.max(...fit); if (!top) return 'No clear age'; const ok = AGES.filter((_, i) => fit[i] >= Math.max(1, top - (top > 2 ? 1 : 0))), at = ok.map(a => AGES.indexOf(a));
  if (at.at(-1)! - at[0] !== at.length - 1) return ok.join(', '); const lo = ok[0].split('–')[0].replace('+', ''), last = ok.at(-1)!; return ok.length === 1 ? last : last === '65+' ? `${lo}+` : `${lo}–${last.split('–')[1]}`;
}
export const spendText = ([a, b]: [number, number]) => a === b ? SPEND[a] : `${SPEND[a]} to ${SPEND[b].toLowerCase()}`;
