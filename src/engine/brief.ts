import type { Finding, Profile, Run } from './types';
import { GENDER, SPOTS, ageText, spendText } from './spots';
import { load, num, priceText } from './words';

const KIND = { landing: 'landing page', quiz: 'quiz', funnel: 'funnel', creative: 'ad creative' };
const LEVEL = { high: 'high', medium: 'medium', low: 'low' };
const CERT = { fact: 'measured', inference: 'follows from measurements', hypothesis: 'hypothesis, run a test' };

export function marketLines(p: Profile): string[] {
  const l = load(p);
  return [p.product && `Product: ${p.product}`, p.offer && `Main message: ${p.offer}`, p.country && `Country: ${p.country}`, p.language && `Language: ${p.language}`, p.audience && `Audience: ${p.audience}`, p.price && `Price: ${priceText(p)}`, l !== null && `The price is ${num(l, 1)}% of the segment’s monthly income`, p.culture && `Local culture and holidays: ${p.culture}`, p.about && `How it works, in the company’s words: ${p.about.replace(/\s+/g, ' ')}`].filter((s): s is string => !!s);
}

/** Задание дизайнеру: кого привлекает креатив, что исправить и какие варианты проверить. */
function adBrief(run: Run, findings: Finding[]): string {
  const c = run.result!.creative!, a = c.audience, m = marketLines(run.profile);
  return [`# Task: ${run.title}`, '', 'Make a new version of the ad creative. Change only what is described below.', '', '## Format', '', `- Placement: ${SPOTS[c.input.spot].name}`, `- Size: ${SPOTS[c.input.spot].shape}`, ...(SPOTS[c.input.spot].safe ? [`- Keep text away from the top ${num(SPOTS[c.input.spot].safe![0] * 100)}% and the bottom ${num(SPOTS[c.input.spot].safe![1] * 100)}%`] : []), '',
    ...(m.length ? ['## Market', '', ...m.map(s => `- ${s}`), ''] : []), '## Who the current version attracts', '', `- Age: ${ageText(a.ages)}`, `- Gender: ${GENDER[a.gender + 2].toLowerCase()}`, `- Spending level: ${spendText(a.spend).toLowerCase()}`, ...(c.match.why ? [`- Compared with our buyers: ${c.match.why}`] : []), '', '## Changes', '',
    ...findings.flatMap((f, i) => [`### ${i + 1}. ${f.title}`, '', `- Where: ${[run.result!.screens.length > 1 && run.result!.screens[f.screen]?.title, f.where].filter(Boolean).join(', ')}`, `- Now: ${f.remove}`, `- Do: ${f.replace}`, `- Why: ${f.why}`, `- Impact: ${LEVEL[f.level]}. Certainty: ${CERT[f.certainty]}`, '']),
    ...(c.variants.length ? ['## Versions to test', '', ...c.variants.map(v => `- ${v.who}: “${v.headline}”. Picture: ${v.picture}`), ''] : []), '## Rules', '', '- Do not make up reviews, numbers, discounts, deadlines or guarantees.', '- The promise must match the page people land on.', '- Look at the result on a phone at arm’s length: the product and the headline must be clear at once.', ''].join('\n');
}

/** Готовое задание в Markdown. Его можно вставить в Claude Code как есть. */
export function brief(run: Run, findings: Finding[]): string {
  if (run.result?.creative) return adBrief(run, findings);
  const m = marketLines(run.profile), out = [`# Task: ${run.title}`, '', `Make these changes to the ${KIND[run.kind]}. Change only what is described below and leave everything else as it is.`, ''];
  if (m.length) out.push('## Market', '', ...m.map(s => `- ${s}`), '');
  out.push('## Changes', '');
  findings.forEach((f, i) => {
    const s = run.result?.screens[f.screen];
    out.push(`### ${i + 1}. ${f.title}`, '', `- Where: ${[s?.title, f.where].filter(Boolean).join(', ')}${s?.url ? ` (${s.url})` : ''}`, `- Remove: ${f.remove}`, `- Replace with: ${f.replace}`, `- Why: ${f.why}`, `- Impact: ${LEVEL[f.level]}. Certainty: ${CERT[f.certainty]}`, ...(f.source ? [`- Source: ${f.source.name}, ${f.source.url}`] : []), '');
  });
  out.push('## Rules', '', '- Do not make up reviews, numbers, discounts, deadlines or guarantees. Where data is missing, leave a placeholder and say what you need from the owner.', '- Keep the site’s style: take colors, fonts and spacing from existing components.', '- Check the page on a 390 px wide phone and on a desktop.', '- Text contrast of at least 4.5, buttons at least 44 px high.', '- At the end, list what changed and what is left for the owner to do.', '');
  return out.join('\n');
}
