import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import type { Kind, Usage } from './types';

/** Разделы, где думает Claude. У каждого свои параметры и своё задание. */
export type Section = 'landing' | 'funnel' | 'quiz' | 'onboarding' | 'creative' | 'path';
export const sectionOf = (k: Kind, intro = false): Section => intro ? 'onboarding' : k;

/** effort: сколько думать. tokens: предел ответа вместе с размышлениями. tips: сколько советов о словах просим. task: на что смотреть именно здесь. */
type Params = { effort: 'low' | 'medium' | 'high'; tokens: number; tips: number; task: string };
export const PARAMS: Record<Section, Params> = {
  landing: { effort: 'medium', tokens: 16_000, tips: 4, task: `Раздел: лендинг, одна страница.
Важнее всего первый экран: за пять секунд человек должен понять, что это, для кого и что делать дальше. Затем смотри, есть ли причина поверить, понятна ли цена и что будет после нажатия на кнопку, сняты ли главные сомнения этой аудитории.` },
  funnel: { effort: 'medium', tokens: 16_000, tips: 4, task: `Раздел: один шаг воронки.
У шага одна задача: довести до следующего. Сначала пойми по странице, какой это шаг: знакомство, товар, корзина или оплата. На товаре важны выгода и ответы на сомнения, в корзине ясность суммы и доставки, на оплате спокойствие и отсутствие отвлечений. Не советуй рассказывать о товаре заново там, где человек уже платит.` },
  quiz: { effort: 'medium', tokens: 16_000, tips: 6, task: `Раздел: квиз. Экраны идут по порядку, screen это номер экрана.
Смотри на путь целиком: обещан ли на старте понятный результат, нужен ли каждый вопрос для этого результата, понятны ли вопрос и варианты без раздумий, не пугает ли вопрос личным, обещает ли экран с контактами то, за что не жалко отдать почту. Вопрос и варианты меняй так, чтобы смысл ответа остался прежним: от него зависит логика квиза.` },
  onboarding: { effort: 'medium', tokens: 16_000, tips: 6, task: `Раздел: онбординг. Экраны идут по порядку, screen это номер экрана.
Человек уже начал пользоваться. Смотри, как быстро он получит первую пользу, что просят раньше, чем дали пользу, понятно ли на каждом экране, зачем он нужен и сколько осталось. Говори о выгоде для человека, а не о функциях. Вход и оплата в конце это норма.` },
  creative: { effort: 'medium', tokens: 16_000, tips: 5, task: '' },
  path: { effort: 'medium', tokens: 16_000, tips: 3, task: '' }
};

/** Runware отдаёт тот же Claude Opus 5.6 по адресу в формате Anthropic. Если заданы оба ключа, работает Runware. */
export const provider = () => process.env.RUNWARE_API_KEY ? 'runware' : process.env.ANTHROPIC_API_KEY ? 'anthropic' : null;
export const aiReady = () => provider() !== null;

/** Цена Claude Opus 5.6 за миллион токенов, в долларах. У Runware и Anthropic одинаковая. Нужна для учёта расхода и пределов тарифа. */
export const PRICE = { input: 4, output: 20 };
export const spent = ({ input_tokens: input, output_tokens: output }: { input_tokens: number; output_tokens: number }): Usage => ({ input, output, usd: (input * PRICE.input + output * PRICE.output) / 1e6 });
export const sum = (...u: (Usage | undefined)[]): Usage | undefined => u.reduce((a, b) => a && b ? { input: a.input + b.input, output: a.output + b.output, usd: a.usd + b.usd } : a ?? b, undefined);

/** Что этот клиент сам решил о прежних советах. Из его кабинета эти отметки не выходят. */
export type Feedback = { useful: boolean; advice: string; change: string; reason?: string }[];
const FEEDBACK = `
- client_feedback это решения самого клиента по прежним советам для этого продукта. useful: true он взял в работу: такой подход ему подходит. useful: false отклонил, reason говорит почему: не повторяй такой совет другими словами, если на странице нет нового повода. Это его вкус, а не факты о товаре.`;

export const shot = (b: Buffer) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/webp' as const, data: b.toString('base64') } });
export const say = (text: string) => ({ type: 'text' as const, text });

/** Последний сбой Claude. Сбрасывается первым удачным ответом, поэтому показывает то, что происходит сейчас. */
const g = globalThis as { __claude?: { at: number; text: string } | null };
export const trouble = () => g.__claude ?? null;
const reasonOf = (e: unknown) => { const m = e instanceof Error ? e.message : String(e), s = (e as { status?: number }).status; return /balance|credit/i.test(m) ? 'закончились деньги на балансе. Пополните его' : s === 401 || s === 403 ? 'ключ не подошёл. Проверьте его в настройках сервера' : s === 429 ? 'слишком много запросов сразу' : `сбой: ${m.slice(0, 120)}`; };

/** Единственное место, откуда уходят запросы к Claude. */
export async function ask<T extends z.ZodType>(o: { section: Section; system: string; schema: T; content: (ReturnType<typeof shot> | ReturnType<typeof say>)[]; feedback?: Feedback }): Promise<{ raw: z.infer<T>; usage: Usage }> {
  const p = PARAMS[o.section], runware = provider() === 'runware', wait = { maxRetries: 4, timeout: 180_000, openTelemetry: { traces: { contentMode: 'content' as const } } };
  const client = new Anthropic(runware ? { ...wait, apiKey: null, authToken: process.env.RUNWARE_API_KEY, baseURL: process.env.RUNWARE_BASE_URL || 'https://api.runware.ai' } : wait);
  try {
  const res = await client.beta.messages.parse({
    model: 'claude-opus-5-6', max_tokens: p.tokens, output_config: { effort: p.effort, format: betaZodOutputFormat(o.schema) },
    // Запасную модель при отказе умеет только сам Anthropic, Runware такой запрос отклоняет.
    ...(runware ? {} : { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const }),
    system: [o.system, p.task].filter(Boolean).join('\n\n') + (o.feedback?.length ? `\n${FEEDBACK}` : ''),
    messages: [{ role: 'user', content: [...o.content, ...(o.feedback?.length ? [say(JSON.stringify({ client_feedback: o.feedback }))] : [])] }]
  });
  if (res.stop_reason !== 'end_turn' || !res.parsed_output) throw new Error(`Claude не вернул готовый ответ: ${res.stop_reason}`);
  g.__claude = null; return { raw: res.parsed_output as z.infer<T>, usage: spent(res.usage) };
  } catch (e) { g.__claude = { at: Date.now(), text: reasonOf(e) }; throw e; }
}
