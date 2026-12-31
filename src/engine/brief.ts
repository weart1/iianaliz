import type { Finding, Profile, Run } from './types';
import { load, num, priceText } from './words';

const KIND = { landing: 'landing page', quiz: 'quiz', funnel: 'funnel' };
const LEVEL = { high: 'high', medium: 'medium', low: 'low' };
const CERT = { fact: 'measured', inference: 'follows from measurements', hypothesis: 'hypothesis, run a test' };

export function marketLines(p: Profile): string[] {
  const l = load(p);
  return [p.product && `Product: ${p.product}`, p.offer && `Main message: ${p.offer}`, p.country && `Country: ${p.country}`, p.language && `Language: ${p.language}`, p.audience && `Audience: ${p.audience}`, p.price && `Price: ${priceText(p)}`, l !== null && `The price is ${num(l, 1)}% of the segment’s monthly income`, p.culture && `Local culture and holidays: ${p.culture}`, p.about && `How it works, in the company’s words: ${p.about.replace(/\s+/g, ' ')}`].filter((s): s is string => !!s);
}

/** Готовое задание в Markdown. Его можно вставить в Claude Code как есть. */
export function brief(run: Run, findings: Finding[]): string {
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
