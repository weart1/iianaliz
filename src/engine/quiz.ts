import type { Check, Draft, Profile, Scan } from './types';
import type { Tunes } from './brain';
import { LIMITS, SRC } from './rules';
import { SAY, langOf, plural, quote, topicOf, twin } from './words';

export type Option = { id: string; text: string };
export type Step = { scan: Scan; options: Option[]; role: 'start' | 'question' | 'contact' | 'result' };

const CONTACT = /mail|почт|телефон|phone|telefon/i;
const SENSITIVE = /возраст|сколько (вам )?лет|вес\b|весите|доход|зарабатыва|зарплат|болезн|здоров|беремен|религи|вероисповед|age\b|how old|weight|income|salary|health|religion|wiek|waga|zarab/i;
const TIME = /\d+\s*(минут|мин\b|секунд|сек\b|minute|min\b|second|sekund)/i;

export const contactInputs = (s: Scan) => s.els.filter(e => e.role === 'input' && (['email', 'tel'].includes(e.type) || CONTACT.test(e.name + ' ' + e.text)));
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
    const sec = Math.max(30, Math.round(total * 8 / 10) * 10), t = sec < 60 ? `${sec} секунд` : plural(Math.round(sec / 60), 'минута', 'минуты', 'минут'), btn = start.scan.els.find(e => e.role === 'action' && !e.nav);
    put('quiz-time', 'Сказано, сколько это займёт', 1, TIME.test(start.scan.text) || !btn ? [] : [{ at: 0, draft: { certainty: 'hypothesis', level: 'low', title: 'Не сказано, сколько времени займёт квиз', remove: 'Старт без обещания', replace: `Строка над кнопкой: число вопросов и что будет в конце`, why: 'Человеку проще согласиться, когда он знает, сколько это продлится и что будет в конце.', evidence: [['Вопросов', String(total)], ['Примерное время', t]], targets: [btn.id], patch: [{ op: 'insert', el: btn.id, where: 'before', type: 'note', value: langOf(steps[0].scan) === 'ru' ? `${plural(total, 'вопрос', 'вопроса', 'вопросов')}, ${say.time}` : `${total} × ${say.question.toLowerCase()}, ${say.time}` }] } }]);
  }

  const blind = qs.filter(x => !x.s.scan.progress), q1 = qs[1] ?? qs[0], h = q1 && head(q1.s);
  put('quiz-progress', 'Видно, сколько осталось', 2, blind.length < total / 2 || !h ? [] : [{ at: q1.i, draft: { certainty: 'hypothesis', level: total <= LIMIT ? 'medium' : 'low', title: 'Не видно, сколько вопросов осталось', remove: 'Вопрос без номера и шкалы', replace: `Строка «${say.question} ${qs.indexOf(q1) + 1} ${say.of} ${total}» и шкала`, why: 'Понятный конец помогает дойти до него. Исследования расходятся: в длинном квизе медленная шкала, наоборот, отталкивает. Поэтому сначала сократите вопросы, потом проверьте шкалу тестом.', evidence: [['Экранов без номера', `${blind.length} из ${total}`]], source: SRC.progress, targets: [h.id], patch: [{ op: 'insert', el: h.id, where: 'before', type: 'progress', value: `${qs.indexOf(q1) + 1}|${total}|${say.question} ${qs.indexOf(q1) + 1} ${say.of} ${total}` }] } }]);

  const topic = topicOf(qs.map(x => ask(x.s))), twins = qs.flatMap((x, k) => { const t = qs.slice(0, k).find(y => twin(ask(x.s), ask(y.s), topic)); return t ? [{ x, t }] : []; });
  put('quiz-twins', 'Вопросы не повторяются', 2, twins.map(({ x, t }) => ({ at: x.i, draft: { certainty: 'inference', level: 'high', title: `Вопрос повторяет вопрос ${qs.indexOf(t) + 1}`, remove: `Весь экран ${quote(ask(x.s))}`, replace: 'Сразу показать следующий вопрос', why: `Раньше уже спрашивали ${quote(ask(t.s))}. Повтор выглядит как ошибка и удлиняет путь.`, evidence: [['Похожий вопрос', `№ ${qs.indexOf(t) + 1}`]], targets: head(x.s) ? [head(x.s).id] : [], patch: [], skipTo: Math.min(x.i + 1, steps.length - 1) } })));
  if (total > LIMIT && !tune['quiz-length']?.off) notes.push(`В квизе ${plural(total, 'вопрос', 'вопроса', 'вопросов')}. Попробуйте уложиться в ${LIMIT}: оставьте только те, ответ на которые меняет результат.`);
  if (!tune['quiz-length']?.off) checks.push({ rule: 'quiz-length', name: `Не больше ${LIMIT} вопросов`, weight: 2, ok: total <= LIMIT });

  const many = qs.filter(x => x.s.options.length > MANY).slice(0, 2);
  put('quiz-options', `Вариантов ответа не больше ${MANY}`, 2, many.map(x => { const o = x.s.options, rest = o.slice(5); return { at: x.i, draft: { certainty: 'inference' as const, level: 'medium' as const, title: `${plural(o.length, 'вариант', 'варианта', 'вариантов')} ответа, человек читает список вместо выбора`, remove: rest.map(r => quote(r.text, 40)).join(', '), replace: `Пять частых вариантов и «${say.other}». Какие оставить, решайте по ответам клиентов`, why: 'Длинный список не помещается на экран телефона. Последние варианты легко не заметить.', evidence: [['Вариантов', String(o.length)], ['Ориентир', 'до 6']] as [string, string][], targets: rest.map(r => r.id), frame: [...(head(x.s) ? [head(x.s).id] : []), ...o.map(r => r.id)], patch: [{ op: 'text' as const, el: rest[0].id, value: say.other }, ...rest.slice(1).map(r => ({ op: 'hide' as const, el: r.id }))] } }; }));

  const open = qs.filter(x => !x.s.options.length && x.s.scan.els.some(e => e.role === 'input')).slice(0, 2);
  put('quiz-open', 'Ответы выбирают, а не печатают', 2, open.map(x => { const i = x.s.scan.els.find(e => e.role === 'input')!; return { at: x.i, draft: { certainty: 'inference' as const, level: 'medium' as const, title: 'Ответ надо печатать', remove: 'Пустое поле для ввода', replace: 'Готовые варианты. Возьмите самые частые ответы, которые люди уже написали', why: 'Набирать текст на телефоне труднее, чем нажать на вариант. Каждый такой экран замедляет квиз.', evidence: [['Готовых вариантов', '0']] as [string, string][], targets: [i.id], patch: [] } }; }));

  const priv = qs.filter(x => SENSITIVE.test(ask(x.s)) && !/зачем|почему|чтобы|why|dlaczego/i.test(x.s.scan.text)).slice(0, 2);
  put('quiz-private', 'Личные вопросы объяснены', 2, priv.flatMap(x => { const e = head(x.s); return e ? [{ at: x.i, draft: { certainty: 'inference' as const, level: 'high' as const, title: 'Личный вопрос без объяснения', remove: `Вопрос ${quote(ask(x.s))} без причины`, replace: `Строка под вопросом: ${quote(say.why)} Если ответ ни на что не влияет, уберите вопрос`, why: 'О возрасте, деньгах и здоровье отвечают, только если понятно зачем. Сведения о здоровье и религии в ЕС особо защищены: без необходимости их лучше не спрашивать.', evidence: [['Объяснение на экране', 'нет']] as [string, string][], targets: [e.id], patch: [{ op: 'insert' as const, el: e.id, where: 'after' as const, type: 'note' as const, value: say.why }] } }] : []; }));

  const ci = steps.findIndex(s => s.role === 'contact'), result = steps.findIndex(s => s.role === 'result');
  put('quiz-contact', 'Результат показывают до просьбы о контактах', 3, ci < 0 || (result >= 0 && result < ci) ? [] : (() => {
    const s = steps[ci].scan, inputs = s.els.filter(e => e.role === 'input' && !['checkbox', 'radio'].includes(e.type)), keep = inputs.find(e => e.type === 'email' || /mail|почт/i.test(e.name + e.text)) ?? contactInputs(s)[0], rest = inputs.filter(e => e !== keep), b = s.els.find(e => e.role === 'action' && !e.nav), hh = head(steps[ci]);
    return [{ at: ci, draft: { certainty: 'inference' as const, level: 'high' as const, title: 'Результат отдают только в обмен на контакты', remove: rest.length ? `Поля ${rest.map(e => quote(e.text || e.name)).join(', ')} и условие «сначала контакты»` : 'Условие «сначала контакты»', replace: `Кнопка ${quote(say.result)}. Почта по желанию, чтобы получить копию`, why: `Человек уже ответил на ${plural(total, 'вопрос', 'вопроса', 'вопросов')} и ждёт обещанного. Просьба о контактах в этот момент выглядит как обман, и часть людей закроет страницу у самой цели.`, evidence: [['Полей до результата', String(inputs.length)]] as [string, string][], targets: inputs.map(e => e.id), patch: [...rest.map(e => ({ op: 'hide' as const, el: e.id })), ...(b ? [{ op: 'text' as const, el: b.id, value: say.result }] : []), ...(hh ? [{ op: 'insert' as const, el: hh.id, where: 'after' as const, type: 'note' as const, value: say.contact }] : [])] } }];
  })());
  if (ci >= 0) notes.push('Проверка остановилась на экране с контактами: платформа никогда не отправляет чужие формы.');
  return { drafts: out, checks, notes };
}
