import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { aiReady, sum } from '../engine/ai';
import type { Feedback } from '../engine/claude';
import { analyze, ready, type Opts } from '../engine/analyze';
import { askCreative, buildCreative, frameFile } from '../engine/creative';
import { DEMO_CREATIVE } from '../engine/demo-creative';
import { DEMO_PROFILE } from '../engine/demo';
import { DEMO_PATH } from '../engine/demo-path';
import { DEST, adItems, askPath, join, measureLink, pageDrafts, pathOf, type Raw as PathRaw } from '../engine/path';
import { UserError, parseUrl } from '../engine/safety';
import type { CreativeInput, Device, Dest, Profile, Result } from '../engine/types';
import { sql } from './db';
import { spend } from './products';
import { getProfile, work } from './runs';
import { PROJECT, SHOTS } from './training';

const MAX = { files: 6, bytes: 4_500_000 }, str = (n: number) => z.string().trim().max(n).default('');
/** Куда ведёт реклама. С этим полем анализ становится общим и стоит две страницы. */
export const Lead = z.object({ to: z.enum(['landing', 'quiz', 'onboarding']), url: z.string().trim().min(3).max(2000), device: z.enum(['phone', 'desktop']).default('phone') });
const Meta = z.object({ page: Lead.optional(), spot: z.enum(['feed', 'story', 'youtube', 'display']), video: z.boolean(), text: str(2000), about: str(4000), title: str(120), frames: z.array(z.object({ w: z.number().int().min(1).max(20_000), h: z.number().int().min(1).max(20_000), at: z.number().min(0).max(36_000).optional() })).min(1).max(MAX.files) });

/** Переводит присланный файл в обычную картинку. Сведения о месте и камере при этом теряются, и это хорошо. */
async function tidy(b: Buffer, to: string) {
  try { const m = await sharp(b, { limitInputPixels: 40_000_000 }).metadata(); if (!['jpeg', 'png', 'webp', 'gif'].includes(m.format)) throw new UserError('We could not open this file. Use JPG, PNG, WebP or MP4'); if (Math.min(m.width, m.height) < 120) throw new UserError('This picture is too small to analyze'); await sharp(b, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1568, height: 1568, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).webp({ quality: 88 }).toFile(to); }
  catch (e) { throw e instanceof UserError ? e : new UserError('We could not open this file. Use JPG, PNG, WebP or MP4'); }
}
async function save(p: string, files: Buffer[], m: z.infer<typeof Meta>, profile: Profile, demo: boolean) {
  const id = randomBytes(8).toString('hex'), dir = path.join(SHOTS, id), input: CreativeInput = { spot: m.spot, video: m.video, text: m.text, frames: m.frames, ...(m.page ? { to: m.page.to } : {}) }, url = m.page && parseUrl(m.page.url).href; await mkdir(dir, { recursive: true });
  try {
    for (const [i, f] of files.entries()) await tidy(f, path.join(dir, frameFile(i)));
    await spend(p, id, demo ? 0 : url ? 2 : 1);
    await sql("insert into runs(id,project_id,kind,device,title,steps,profile,demo,stage,creative) values ($1,$2,$8,$9,$3,$4,$5,$6,'Waiting in the queue',$7)", [id, p, m.title || (url ? `Ad and ${new URL(url).hostname.replace(/^www\./, '')}` : 'Ad creative'), JSON.stringify(url ? [{ title: DEST[m.page!.to], url, visits: null }] : files.map((_, i) => ({ title: `Frame ${i + 1}`, url: '', visits: null }))), JSON.stringify({ ...profile, about: m.about || undefined }), demo, JSON.stringify(input), url ? 'path' : 'creative', m.page?.device ?? 'phone']);
  } catch (e) { await rm(dir, { recursive: true, force: true }); throw e; }
  void work(); return id;
}

export async function createCreative(req: Request, p = PROJECT) {
  if (!aiReady()) throw new UserError('Creative analysis is not switched on yet: it needs a Claude key on the server. You can open the ready-made sample');
  if (Number(req.headers.get('content-length')) > MAX.bytes + 100_000) throw new UserError('The file is too large');
  const form = await req.formData().catch(() => { throw new UserError('The upload was interrupted. Please try again'); }), files = form.getAll('file').filter((f): f is File => f instanceof File), raw = form.get('meta');
  const m = Meta.parse(JSON.parse(typeof raw === 'string' ? raw : '')); if (!files.length || files.length !== m.frames.length) throw new UserError('Add a picture or a video'); if (files.reduce((s, f) => s + f.size, 0) > MAX.bytes) throw new UserError('The file is too large');
  await getProfile(p); return save(p, await Promise.all(files.map(async f => Buffer.from(await f.arrayBuffer()))), m, await getProfile(p), false);
}
/** Картинки уже у нас, например скачаны по ссылке. */
export async function creativeFrom(files: Buffer[], m: { spot: CreativeInput['spot']; text: string; about: string; title: string; page?: z.infer<typeof Lead> }, p: string) {
  if (!aiReady()) throw new UserError('Creative analysis is not switched on yet: it needs a Claude key on the server');
  const frames = await Promise.all(files.map(async b => { const i = await sharp(b, { limitInputPixels: 40_000_000 }).metadata().catch(() => { throw new UserError('This link does not lead to a picture. Use JPG, PNG or WebP'); }); return { w: i.width, h: i.height }; }));
  return save(p, files, { ...m, video: false, frames }, await getProfile(p), false);
}
export async function demoCreative(p = PROJECT) { await getProfile(p); const d = DEMO_CREATIVE; return save(p, [await readFile(path.resolve(d.file))], { ...d.input, about: '', title: d.title }, DEMO_PROFILE, true); }
export async function demoPath(p = PROJECT) { await getProfile(p); const d = DEMO_CREATIVE; return save(p, [await readFile(path.resolve(d.file))], { ...d.input, about: '', title: DEMO_PATH.title, page: { to: 'landing', url: DEMO_PATH.url, device: 'phone' } }, DEMO_PROFILE, true); }

const MUTE = 'Claude did not respond. Your pages were not used up. Please try again in a few minutes';
/** Общий разбор: реклама и страница читаются одновременно, затем Claude смотрит на них вместе. */
export async function runPath(dir: string, input: CreativeInput, run: { url: string; device: Device; title: string }, profile: Profile, demo: boolean, o: Omit<Opts, 'dir' | 'bridge'>): Promise<Result> {
  const to: Dest = input.to ?? 'landing', images = await Promise.all(input.frames.map((_, i) => readFile(path.join(dir, frameFile(i))))), sizes = await Promise.all(images.map(async b => { const m = await sharp(b).metadata(); return { w: m.width, h: m.height }; }));
  const ask = <T,>(x: Promise<T>) => x.catch(e => { console.error('Общий анализ не удался:', e instanceof Error ? e.message : e); throw new UserError(MUTE); });
  await o.onStage?.('Claude is looking at your ad'); const seen = demo ? Promise.resolve({ raw: DEMO_CREATIVE.raw, usage: undefined }) : ask(askCreative(images, input, profile, o.feedback)); seen.catch(() => {}); // страница может не открыться раньше, чем придёт ответ
  let both: { raw: PathRaw; usage?: Result['usage'] } | undefined, built: ReturnType<typeof pathOf> | undefined, extra: ReturnType<typeof adItems> = [];
  const page = await analyze({ kind: to === 'landing' ? 'landing' : 'quiz', device: run.device, title: run.title, steps: [{ title: DEST[to], url: run.url, visits: null }] }, profile, { ...o, dir, intro: to === 'onboarding', quiet: demo, bridge: async (scans, found) => {
    const ad = (await seen).raw, link = measureLink(ad, input, scans), have = [...found, ...ad.advice.map(a => a.title), ...(link.draft ? [link.draft.draft.title] : [])];
    both = demo ? { raw: DEMO_PATH.raw } : await ask(askPath({ frames: images, first: await readFile(path.join(dir, 'screen-0.webp')), input, to, ad, scans, profile, found: have, samples: o.brain?.samples, feedback: o.feedback }));
    built = pathOf(both.raw, ad, input, to, scans, profile, link.checks); extra = adItems(both.raw, ad, input, scans, profile, sizes);
    return [...(link.draft ? [link.draft] : []), ...pageDrafts(both.raw, ad, input, scans, profile)];
  } });
  const ad = await seen; if (!both || !built) throw new Error('Связь рекламы и страницы не посчитана');
  await o.onStage?.('Putting it together'); const pic = await buildCreative(ad.raw, images, input, profile, dir, extra); pic.creative!.copy = built.copy;
  const all = join(pic, page, built.path); return { ...all, ready: ready(all.checks), ai: page.ai === 'failed' ? 'failed' : 'ok', usage: sum(ad.usage, page.usage, both.usage) };
}

/** Разбор из очереди. Кадры уже лежат в папке анализа. */
export async function runCreative(dir: string, input: CreativeInput, profile: Profile, demo: boolean, stage: (s: string) => unknown, feedback?: Feedback): Promise<Result> {
  const images = await Promise.all(input.frames.map((_, i) => readFile(path.join(dir, frameFile(i)))));
  if (demo) return buildCreative(DEMO_CREATIVE.raw, images, input, profile, dir);
  await stage('Claude is looking at your creative'); let r: Awaited<ReturnType<typeof askCreative>>;
  try { r = await askCreative(images, input, profile, feedback); } catch (e) { console.error('Оценка креатива не удалась:', e instanceof Error ? e.message : e); throw new UserError('Claude did not respond. Your page was not used up. Please try again in a few minutes'); }
  await stage('Marking what to fix'); return { ...await buildCreative(r.raw, images, input, profile, dir), usage: r.usage };
}
