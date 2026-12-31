import type { Finding, Profile, Run } from './types';
import { load, num, priceText } from './words';

const KIND = { landing: 'лендинг', quiz: 'квиз', funnel: 'воронка' };
const LEVEL = { high: 'сильное', medium: 'среднее', low: 'слабое' };
const CERT = { fact: 'измерено', inference: 'вывод из измерений', hypothesis: 'гипотеза, проверить тестом' };

export function marketLines(p: Profile): string[] {
  const l = load(p);
  return [p.product && `Товар: ${p.product}`, p.offer && `Главная фраза: ${p.offer}`, p.country && `Страна: ${p.country}`, p.language && `Язык: ${p.language}`, p.audience && `Аудитория: ${p.audience}`, p.price && `Цена: ${priceText(p)}`, l !== null && `Цена занимает ${num(l, 1)}% месячного дохода сегмента`, p.culture && `Культура и праздники рынка: ${p.culture}`, p.about && `Как всё устроено, со слов компании: ${p.about.replace(/\s+/g, ' ')}`].filter((s): s is string => !!s);
}

/** Готовое задание в Markdown. Его можно вставить в Claude Code как есть. */
export function brief(run: Run, findings: Finding[]): string {
  const m = marketLines(run.profile), out = [`# Задание: ${run.title}`, '', `Внеси правки в ${KIND[run.kind]}. Меняй только то, что описано ниже, остальное не трогай.`, ''];
  if (m.length) out.push('## Рынок', '', ...m.map(s => `- ${s}`), '');
  out.push('## Правки', '');
  findings.forEach((f, i) => {
    const s = run.result?.screens[f.screen];
    out.push(`### ${i + 1}. ${f.title}`, '', `- Где: ${[s?.title, f.where].filter(Boolean).join(', ')}${s?.url ? ` (${s.url})` : ''}`, `- Убрать: ${f.remove}`, `- Заменить на: ${f.replace}`, `- Почему: ${f.why}`, `- Влияние: ${LEVEL[f.level]}. Уверенность: ${CERT[f.certainty]}`, ...(f.source ? [`- Источник: ${f.source.name}, ${f.source.url}`] : []), '');
  });
  out.push('## Правила', '', '- Не придумывай отзывы, цифры, скидки, сроки и гарантии. Где данных нет, оставь место и напиши, что нужно от владельца.', '- Сохрани стиль сайта: цвета, шрифты и отступы бери из существующих компонентов.', '- Проверь страницу на телефоне шириной 390 px и на компьютере.', '- Контраст текста не ниже 4,5, высота кнопок от 44 px.', '- В конце перечисли, что изменено, и что осталось сделать владельцу.', '');
  return out.join('\n');
}
