import type { Copies, Creative, Finding, Profile, Run } from './types';
import { COPY, GENDER, SPOTS, ageText, spendText } from './spots';
import { load, num, priceText } from './words';

const KIND = { landing: 'landing page', quiz: 'quiz', funnel: 'funnel', creative: 'ad creative', path: 'ad and page' };
const TO = { landing: 'landing page', quiz: 'quiz', onboarding: 'onboarding' };
const LEVEL = { high: 'high', medium: 'medium', low: 'low' };
const CERT = { fact: 'measured', inference: 'follows from measurements', hypothesis: 'hypothesis, run a test' };

export function marketLines(p: Profile): string[] {
  const l = load(p);
  return [p.product && `Product: ${p.product}`, p.offer && `Main message: ${p.offer}`, p.country && `Country: ${p.country}`, p.language && `Language: ${p.language}`, p.audience && `Audience: ${p.audience}`, p.price && `Price: ${priceText(p)}`, l !== null && `The price is ${num(l, 1)}% of the segment’s monthly income`, p.culture && `Local culture and holidays: ${p.culture}`, p.about && `How it works, in the company’s words: ${p.about.replace(/\s+/g, ' ')}`].filter((s): s is string => !!s);
}

const format = (c: Creative) => [`- Placement: ${SPOTS[c.input.spot].name}`, `- Size: ${SPOTS[c.input.spot].shape}`, ...(SPOTS[c.input.spot].safe ? [`- Keep text away from the top ${num(SPOTS[c.input.spot].safe![0] * 100)}% and the bottom ${num(SPOTS[c.input.spot].safe![1] * 100)}%`] : [])];
const adItem = (run: Run, f: Finding, i: number) => [`### ${i + 1}. ${f.title}`, '', `- Where: ${[run.result!.screens.filter(s => s.side !== 'page').length > 1 && run.result!.screens[f.screen]?.title, f.where].filter(Boolean).join(', ')}`, `- Now: ${f.remove}`, `- Do: ${f.replace}`, `- Why: ${f.why}`, `- Impact: ${LEVEL[f.level]}. Certainty: ${CERT[f.certainty]}`, ''];
const pageItem = (run: Run, f: Finding, i: number) => { const s = run.result?.screens[f.screen]; return [`### ${i + 1}. ${f.title}`, '', `- Where: ${[s?.title, f.where].filter(Boolean).join(', ')}${s?.url ? ` (${s.url})` : ''}`, `- Remove: ${f.remove}`, `- Replace with: ${f.replace}`, `- Why: ${f.why}`, `- Impact: ${LEVEL[f.level]}. Certainty: ${CERT[f.certainty]}`, ...(f.source ? [`- Source: ${f.source.name}, ${f.source.url}`] : []), '']; };
function copyLines(c: Creative): string[] {
  const t: Copies | undefined = c.copy, all = t ? [t.better, ...t.options].filter(x => !!x) : []; if (!all.length) return [];
  return ['## Text next to the ad', '', ...(c.input.text ? [`Current text: “${c.input.text.replace(/\s+/g, ' ')}”`, ''] : []), ...all.flatMap((x, i) => [`### Version ${i + 1}: ${x.angle}`, '', ...(x.headline ? [`- Headline: ${x.headline}`] : []), `- Text: ${x.text.replace(/\s+/g, ' ')}`, `- Button: ${x.button}`, `- Why: ${x.why}`, '']), `Keep the text within ${COPY[c.input.spot].text} characters, so that people see all of it.`, ''];
}

/** Задание дизайнеру: кого привлекает креатив, что исправить и какие варианты проверить. */
function adBrief(run: Run, findings: Finding[]): string {
  const c = run.result!.creative!, a = c.audience, m = marketLines(run.profile);
  return [`# Task: ${run.title}`, '', 'Make a new version of the ad creative. Change only what is described below.', '', '## Format', '', ...format(c), '',
    ...(m.length ? ['## Market', '', ...m.map(s => `- ${s}`), ''] : []), '## Who the current version attracts', '', `- Age: ${ageText(a.ages)}`, `- Gender: ${GENDER[a.gender + 2].toLowerCase()}`, `- Spending level: ${spendText(a.spend).toLowerCase()}`, ...(c.match.why ? [`- Compared with our buyers: ${c.match.why}`] : []), '', '## Changes', '',
    ...findings.flatMap((f, i) => adItem(run, f, i)), ...copyLines(c),
    ...(c.variants.length ? ['## Versions to test', '', ...c.variants.map(v => `- ${v.who}: “${v.headline}”. Picture: ${v.picture}`), ''] : []), '## Rules', '', '- Do not make up reviews, numbers, discounts, deadlines or guarantees.', '- The promise must match the page people land on.', '- Look at the result on a phone at arm’s length: the product and the headline must be clear at once.', ''].join('\n');
}
/** Общее задание: части рекламы и страницы отделены, чтобы их могли делать разные люди. */
function pathBrief(run: Run, findings: Finding[]): string {
  const r = run.result!, c = r.creative!, p = r.path!, m = marketLines(run.profile), to = TO[p.to], side = (s: 'ad' | 'page') => findings.filter(f => r.screens[f.screen]?.side === s), ad = side('ad'), page = side('page'), weak = p.threads.filter(t => t.value && t.value < 4).sort((x, y) => x.value - y.value);
  return [`# Task: ${run.title}`, '', `People see the ad, click and land on the ${to}. Make the two work as one path. Change only what is described below and leave everything else as it is.`, '', ...(p.sum ? [`Main problem: ${p.sum}`, ''] : []), ...(p.first === 'none' || !p.firstWhy ? [] : [`Start with: ${{ ad: 'the ad', page: `the ${to}`, both: 'both at once' }[p.first]}. ${p.firstWhy}`, '']),
    ...(m.length ? ['## Market', '', ...m.map(s => `- ${s}`), ''] : []), ...(weak.length ? ['## Where the ad and the page disagree', '', ...weak.map(t => `- ${t.name}: ${t.value} of 5. ${[t.ad && `The ad: ${t.ad}`, t.page && `The page: ${t.page}`].filter(Boolean).join('. ')}${t.why ? `. ${t.why}` : ''}`), ''] : []),
    ...(page.length ? [`## Changes on the ${to}`, '', ...page.flatMap((f, i) => pageItem(run, f, i))] : []), ...(ad.length ? ['## Changes in the ad', '', ...format(c), '', ...ad.flatMap((f, i) => adItem(run, f, i))] : []), ...copyLines(c),
    '## Rules', '', '- Do not make up reviews, numbers, discounts, deadlines or guarantees. If the ad promises something the page does not confirm, ask the owner which one is true.', '- The first screen must repeat the promise of the ad in the same words.', '- Keep the site’s style: take colors, fonts and spacing from existing components.', '- Publish the changes in the ad and on the page together. If you change only one, they drift apart again.', '- At the end, list what changed and what is left for the owner to do.', ''].join('\n');
}

/** Готовое задание в Markdown. Его можно вставить в Claude Code как есть. */
export function brief(run: Run, findings: Finding[]): string {
  if (run.result?.path) return pathBrief(run, findings); if (run.result?.creative) return adBrief(run, findings);
  const m = marketLines(run.profile), out = [`# Task: ${run.title}`, '', `Make these changes to the ${KIND[run.kind]}. Change only what is described below and leave everything else as it is.`, ''];
  if (m.length) out.push('## Market', '', ...m.map(s => `- ${s}`), '');
  out.push('## Changes', '');
  findings.forEach((f, i) => out.push(...pageItem(run, f, i)));
  out.push('## Rules', '', '- Do not make up reviews, numbers, discounts, deadlines or guarantees. Where data is missing, leave a placeholder and say what you need from the owner.', '- Keep the site’s style: take colors, fonts and spacing from existing components.', '- Check the page on a 390 px wide phone and on a desktop.', '- Text contrast of at least 4.5, buttons at least 44 px high.', '- At the end, list what changed and what is left for the owner to do.', '');
  return out.join('\n');
}
