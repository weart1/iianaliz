import type { Check, Draft, Profile, Scan } from './types';
import type { Tunes } from './brain';
import { LIMITS, SRC } from './rules';
import { SAY, langOf, plural, quote, topicOf, twin } from './words';

export type Option = { id: string; text: string; on?: boolean };
export type Step = { scan: Scan; options: Option[]; role: 'start' | 'question' | 'info' | 'offer' | 'contact' | 'result' };

const CONTACT = /mail|почт|телефон|phone|telefon/i;
const SENSITIVE = /возраст|сколько (вам )?лет|вес\b|весите|доход|do you earn|зарабатыва|зарплат|болезн|здоров|беремен|религи|вероисповед|age\b|how old|weight|income|salary|health|religion|wiek|waga|zarab/i;
const TIME = /\d+[\s-]*(минут|мин\b|секунд|сек\b|minute|min\b|second|sekund)/i;

export const contactInputs = (s: Scan) => s.els.filter(e => e.role === 'input' && (['email', 'tel'].includes(e.type) || CONTACT.test(e.name + ' ' + e.text)));
/** Пароль и карта: на таком экране останавливаемся и ничего не вписываем. */
export const secretInputs = (s: Scan) => s.els.filter(e => e.role === 'input' && (e.type === 'password' || /card.?(number|no)|cardnumber|\bcc.?(num|number|exp)|\bcvv|\bcvc|\biban|номер карты|numer karty/i.test(`${e.name} ${e.text}`)));
const ask = (s: Step) => s.scan.els.find(e => e.role === 'h1')?.text ?? s.scan.els.find(e => e.role === 'heading')?.text ?? s.scan.els.find(e => e.role === 'text')?.text ?? '';
const head = (s: Step) => s.scan.els.find(e => e.role === 'h1' || e.role === 'heading') ?? s.scan.els[0];

/** Проверяет квиз целиком и раскладывает советы по экранам. Номер экрана считается с нуля. */
export function quizRules(steps: Step[], _p: Profile, tune: Tunes = {}): { drafts: { at: number; draft: Draft }[]; checks: Check[]; notes: string[] } {
  const out: { at: number; draft: Draft }[] = [], checks: Check[] = [], notes: string[] = [];
  const LIMIT = tune['quiz-length']?.limit ?? LIMITS['quiz-length'].value, MANY = tune['quiz-options']?.limit ?? LIMITS['quiz-options'].value;
  const put = (rule: string, name: string, weight: number, found: { at: number; draft: Omit<Draft, 'rule'> }[]) => { const t = tune[rule]; if (t?.off) return; if (t?.level) found.forEach(f => { f.draft.level = t.level!; }); checks.push({ rule, name, weight, ok: !found.length }); found.forEach(f => out.push({ at: f.at, draft: { rule, by: 'rule', ...f.draft } })); };
  const qs = steps.map((s, i) => ({ s, i })).filter(x => x.s.role === 'question'), say = SAY[langOf(steps[0].scan)], total = qs.length;

  const start = steps[0].role === 'start' ? steps[0] : null;
  if (start) {
    const sec = Math.max(30, Math.round(total * 8 / 10) * 10), t = sec < 60 ? `${sec} seconds` : plural(Math.round(sec / 60), 'minute', 'minutes'), btn = start.scan.els.find(e => e.role === 'action' && !e.nav);
    put('quiz-time', 'People know how long it takes', 1, TIME.test(start.scan.text) || !btn ? [] : [{ at: 0, draft: { certainty: 'hypothesis', level: 'low', title: 'The quiz doesn’t say how long it takes', remove: 'A start with no expectations set', replace: `A line above the button: how many questions and what comes at the end`, why: 'It is easier to say yes when you know how long it takes and what you get at the end.', evidence: [['Questions', String(total)], ['Approximate time', t]], targets: [btn.id], patch: [{ op: 'insert', el: btn.id, where: 'before', type: 'note', value: langOf(steps[0].scan) === 'en' ? `${plural(total, 'question', 'questions')}, ${say.time}` : `${say.count} ${total}, ${say.time}` }] } }]);
  }

  const blind = qs.filter(x => !x.s.scan.progress), q1 = qs[1] ?? qs[0], h = q1 && head(q1.s);
  put('quiz-progress', 'People see how much is left', 2, blind.length < total / 2 || !h ? [] : [{ at: q1.i, draft: { certainty: 'hypothesis', level: total <= LIMIT ? 'medium' : 'low', title: 'People can’t see how many questions are left', remove: 'A question with no number or progress bar', replace: `The line “${say.question} ${qs.indexOf(q1) + 1} ${say.of} ${total}” and a progress bar`, why: 'A visible end helps people reach it. Studies disagree: in a long quiz a slow bar can put people off. So cut the questions first, then test the bar.', evidence: [['Screens without a number', `${blind.length} of ${total}`]], source: SRC.progress, targets: [h.id], patch: [{ op: 'insert', el: h.id, where: 'before', type: 'progress', value: `${qs.indexOf(q1) + 1}|${total}|${say.question} ${qs.indexOf(q1) + 1} ${say.of} ${total}` }] } }]);

  const topic = topicOf(qs.map(x => ask(x.s))), twins = qs.flatMap((x, k) => { const t = qs.slice(0, k).find(y => ask(x.s).includes('?') === ask(y.s).includes('?') && twin(ask(x.s), ask(y.s), topic)); return t ? [{ x, t }] : []; });
  put('quiz-twins', 'No repeated questions', 2, twins.map(({ x, t }) => ({ at: x.i, draft: { certainty: 'inference', level: 'high', title: `This question repeats question ${qs.indexOf(t) + 1}`, remove: `The whole screen ${quote(ask(x.s))}`, replace: 'Go straight to the next question', why: `You already asked ${quote(ask(t.s))}. A repeat looks like a bug and makes the quiz longer.`, evidence: [['Similar question', `no. ${qs.indexOf(t) + 1}`]], targets: head(x.s) ? [head(x.s).id] : [], patch: [], skipTo: Math.min(x.i + 1, steps.length - 1) } })));
  if (total > LIMIT && !tune['quiz-length']?.off) notes.push(`The quiz has ${plural(total, 'question', 'questions')}. Try to fit into ${LIMIT}: keep only the ones whose answer changes the result.`);
  if (!tune['quiz-length']?.off) checks.push({ rule: 'quiz-length', name: `No more than ${LIMIT} questions`, weight: 2, ok: total <= LIMIT });

  const many = qs.filter(x => x.s.options.length > MANY).slice(0, 2);
  put('quiz-options', `No more than ${MANY} answer options`, 2, many.map(x => { const o = x.s.options, rest = o.slice(5); return { at: x.i, draft: { certainty: 'inference' as const, level: 'medium' as const, title: `${plural(o.length, 'answer option', 'answer options')}: people read a list instead of choosing`, remove: rest.map(r => quote(r.text, 40)).join(', '), replace: `The five most common options and “${say.other}”. Use your customers’ answers to decide which to keep`, why: 'A long list doesn’t fit on a phone screen. The last options are easy to miss.', evidence: [['Options', String(o.length)], ['Guideline', `up to ${MANY}`]] as [string, string][], targets: rest.map(r => r.id), frame: [...(head(x.s) ? [head(x.s).id] : []), ...o.map(r => r.id)], patch: [{ op: 'text' as const, el: rest[0].id, value: say.other }, ...rest.slice(1).map(r => ({ op: 'hide' as const, el: r.id }))] } }; }));

  const open = qs.filter(x => !x.s.options.length && x.s.scan.els.some(e => e.role === 'input')).slice(0, 2);
  put('quiz-open', 'Answers are picked, not typed', 2, open.map(x => { const i = x.s.scan.els.find(e => e.role === 'input')!; return { at: x.i, draft: { certainty: 'inference' as const, level: 'medium' as const, title: 'People have to type the answer', remove: 'An empty text field', replace: 'Ready-made options. Take the most common answers people have already typed', why: 'Typing on a phone is harder than tapping an option. Every screen like this slows the quiz down.', evidence: [['Ready-made options', '0']] as [string, string][], targets: [i.id], patch: [] } }; }));

  const priv = qs.filter(x => SENSITIVE.test(ask(x.s)) && !/зачем|почему|чтобы|why|dlaczego/i.test(x.s.scan.text)).slice(0, 2);
  put('quiz-private', 'Personal questions are explained', 2, priv.flatMap(x => { const e = head(x.s); return e ? [{ at: x.i, draft: { certainty: 'inference' as const, level: 'high' as const, title: 'A personal question with no explanation', remove: `The question ${quote(ask(x.s))} with no reason given`, replace: `A line under the question: ${quote(say.why)} If the answer changes nothing, remove the question`, why: 'People answer questions about age, money and health only when they see why. Health and religion data is specially protected in the EU, so don’t ask for it unless you must.', evidence: [['Explanation on the screen', 'none']] as [string, string][], targets: [e.id], patch: [{ op: 'insert' as const, el: e.id, where: 'after' as const, type: 'note' as const, value: say.why }] } }] : []; }));

  const ci = steps.findIndex(s => s.role === 'contact'), result = steps.findIndex(s => s.role === 'result');
  put('quiz-contact', 'The result comes before the contact form', 3, ci < 0 || (result >= 0 && result < ci) ? [] : (() => {
    const s = steps[ci].scan, inputs = s.els.filter(e => e.role === 'input' && !['checkbox', 'radio'].includes(e.type)), keep = inputs.find(e => e.type === 'email' || /mail|почт/i.test(e.name + e.text)) ?? contactInputs(s)[0], rest = inputs.filter(e => e !== keep), b = s.els.find(e => e.role === 'action' && !e.nav), hh = head(steps[ci]);
    return [{ at: ci, draft: { certainty: 'inference' as const, level: 'high' as const, title: 'People get the result only in exchange for contacts', remove: rest.length ? `The fields ${rest.map(e => quote(e.text || e.name)).join(', ')} and the “contacts first” condition` : 'The “contacts first” condition', replace: `A ${quote(say.result)} button. Email is optional, to get a copy`, why: `People have answered ${plural(total, 'question', 'questions')} and expect what you promised. Asking for contacts now feels like a trick, and some will close the page right before the end.`, evidence: [['Fields before the result', String(inputs.length)]] as [string, string][], targets: inputs.map(e => e.id), patch: [...rest.map(e => ({ op: 'hide' as const, el: e.id })), ...(b ? [{ op: 'text' as const, el: b.id, value: say.result }] : []), ...(hh ? [{ op: 'insert' as const, el: hh.id, where: 'after' as const, type: 'note' as const, value: say.contact }] : [])] } }];
  })());
  if (ci >= 0) notes.push('The check stopped at the contact screen: we never submit other people’s forms.');
  if (steps.at(-1)!.role === 'offer') notes.push('The check stopped at the pricing screen: we never press a button that can lead to a payment.');
  return { drafts: out, checks, notes };
}
