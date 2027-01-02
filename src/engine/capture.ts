import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import sharp from 'sharp';
import type { Box, Device, Draft, Op, Scan, Shot } from './types';
import { DEMO_HOST, UserError, allowed } from './safety';
import type { Option } from './quiz';

const SCRIPT = path.join(process.cwd(), 'src/engine/browser.js');
const DEMO = path.join(process.cwd(), 'public/demo');
const MAX_H = 8000, SCALE = 2;
const SIZE = { phone: { width: 390, height: 780 }, desktop: { width: 1280, height: 800 } };

let shared: Promise<Browser> | null = null;
export async function browser() {
  if (shared) { const b = await shared.catch(() => null); if (b?.isConnected()) return b; }
  shared = chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined });
  try { return await shared; } catch (e) { shared = null; throw new Error('Не удалось запустить браузер. Выполните npm run browser', { cause: e }); }
}
export const closeBrowser = async () => { const b = await shared?.catch(() => null); shared = null; await b?.close(); };

export async function openContext(device: Device): Promise<BrowserContext> {
  const ctx = await (await browser()).newContext({ viewport: SIZE[device], deviceScaleFactor: SCALE, isMobile: device === 'phone', hasTouch: device === 'phone', bypassCSP: true, serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: false, permissions: [] });
  ctx.setDefaultTimeout(15_000);
  await ctx.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.hostname === DEMO_HOST) { const f = path.basename(u.pathname); return /^[a-z-]+\.html$/.test(f) ? r.fulfill({ body: await readFile(path.join(DEMO, f)), contentType: 'text/html; charset=utf-8' }) : r.fulfill({ status: 404 }); }
    return await allowed(u.href) ? r.continue() : r.abort('blockedbyclient');
  });
  return ctx;
}

const union = (b: Box[]): Box => { const x = Math.min(...b.map(i => i.x)), y = Math.min(...b.map(i => i.y)); return { x, y, w: Math.max(...b.map(i => i.x + i.w)) - x, h: Math.max(...b.map(i => i.y + i.h)) - y }; };
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const lum = (c: number[]) => { const f = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
const ratio = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
/** Подтверждают ли пиксели, что фон такой, как в стилях, и что текст на нём действительно бледный. */
export function paints(px: Uint8Array, W: number, H: number, b: Box, e: { bg: string; contrast: number | null }) {
  const x0 = Math.max(0, Math.round(b.x)), y0 = Math.max(0, Math.round(b.y)), x1 = Math.min(W, Math.round(b.x + b.w)), y1 = Math.min(H, Math.round(b.y + b.h)), bins = new Map<number, number>(); let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 3, key = (px[i] >> 3) << 10 | (px[i + 1] >> 3) << 5 | px[i + 2] >> 3; bins.set(key, (bins.get(key) ?? 0) + 1); n++; }
  if (!n) return false; const rgb = (k: number) => [(k >> 10) * 8 + 4, (k >> 5 & 31) * 8 + 4, (k & 31) * 8 + 4], sorted = [...bins].sort((p, q) => q[1] - p[1]), bg = rgb(sorted[0][0]), want = [1, 3, 5].map(i => parseInt(e.bg.slice(i, i + 2), 16));
  if (sorted[0][1] / n < .3 || ratio(bg, want) > 1.2) return false;
  const ink = sorted.slice(1).filter(([, c]) => c / n > .004).reduce((m, [k]) => Math.max(m, ratio(rgb(k), bg)), 1), said = e.contrast ?? 21;
  return ink > 1.15 && ink < said * 1.35 + .2;
}

/** Открытая страница: умеет описать себя, снять кадр и временно показать правку. */
export class Live {
  private overlay: string | null = null;
  private full: Buffer | null = null;
  constructor(readonly page: Page, readonly dir: string, readonly device: Device) {}

  private async call<T>(fn: string, ...args: unknown[]): Promise<T> {
    if (!await this.page.evaluate('!!window.__an').catch(() => false)) await this.page.evaluate(await readFile(SCRIPT, 'utf8'));
    return this.page.evaluate(`window.__an.${fn}(${args.map(a => JSON.stringify(a)).join(',')})`) as Promise<T>;
  }

  async open(url: string) {
    let res; try { res = await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 }); }
    catch (e) { throw new UserError(`The page did not open: ${url}. Check the link and that the site is up`, { cause: e }); }
    if (res && res.status() >= 400) throw new UserError(`The site returned error ${res.status()}: ${url}`);
    await this.page.waitForLoadState('load', { timeout: 12_000 }).catch(() => {});
    await this.page.evaluate(`(async()=>{for(let y=0;y<Math.min(document.documentElement.scrollHeight,${MAX_H});y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,60))}scrollTo(0,0)})()`);
    await this.page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
    await this.page.evaluate('document.fonts.ready.then(()=>0)').catch(() => {});
    await this.page.addStyleTag({ content: '*,*::before,*::after{animation-duration:.01ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:.01ms!important;transition-delay:0s!important;caret-color:transparent!important;scroll-behavior:auto!important}' }).catch(() => {});
    await this.page.waitForTimeout(250);
  }

  async scan(): Promise<Scan> { const s = await this.call<Scan>('scan'); this.overlay = s.overlay; this.full = null; return s; }
  options = () => this.call<Option[]>('options');
  next = () => this.call<Option | null>('next');
  ready = () => this.call<{ act: boolean; text: string }>('ready');
  sign = () => this.call<string>('sign');
  click = (id: string) => this.call<void>('click', id);
  fill = (id: string, v: string) => this.call<void>('fill', id, v);

  /** Возвращает страницу к исходному виду. Окно поверх страницы прячем, иначе оно закроет остальные снимки. */
  private async reset(hideOverlay = true) { await this.call('revert'); if (hideOverlay && this.overlay) await this.call('apply', [{ op: 'hide', el: this.overlay }] satisfies Op[]); }

  private async raw(clip: Box) { return this.page.screenshot({ fullPage: true, clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h }, animations: 'disabled' }); }
  private async save(name: string, img: Buffer, width?: number) {
    await mkdir(this.dir, { recursive: true }); const p = sharp(img); if (width) p.resize({ width, withoutEnlargement: true });
    await writeFile(path.join(this.dir, name), await p.webp({ quality: 84 }).toBuffer()); return name;
  }

  async whole(name: string) {
    await this.reset(); const w = SIZE[this.device].width, h = Math.min(await this.call<number>('height'), MAX_H);
    this.full = await this.raw({ x: 0, y: 0, w, h }); return { file: await this.save(name, this.full, this.device === 'phone' ? 600 : 1100), w, h };
  }
  /** Верх уже снятого экрана: нужен, когда совет предлагает убрать предыдущий экран целиком. */
  async topOf(name: string, h: number): Promise<Shot> {
    await this.reset(); const w = SIZE[this.device].width, img = await this.raw({ x: 0, y: 0, w, h }); return { file: await this.save(name, img), w, h, marks: [] };
  }

  private crop(marks: Box[], pageH: number, h?: number, y?: number): Box {
    const W = SIZE[this.device].width, phone = this.device === 'phone', u = union(marks), w = phone ? W : clamp(u.w + 160, 640, W);
    const H = h ?? clamp(u.h + 130, phone ? 330 : 400, phone ? 780 : 760), top = y ?? (u.h + 60 > H ? u.y - 24 : u.y + u.h / 2 - H / 2);
    return { x: Math.round(clamp(u.x + u.w / 2 - w / 2, 0, W - w)), y: Math.round(clamp(top, 0, Math.max(0, pageH - H))), w: Math.round(w), h: Math.round(Math.min(H, pageH)) };
  }
  private relative(marks: Box[], c: Box): Box[] {
    return marks.map(m => { const x = Math.max(m.x, c.x), y = Math.max(m.y, c.y); return { x: x - c.x, y: y - c.y, w: Math.min(m.x + m.w, c.x + c.w) - x, h: Math.min(m.y + m.h, c.y + c.h) - y }; }).filter(m => m.w > 3 && m.h > 3);
  }

  /** Снимает блок как есть, применяет правку, снимает снова и всё отменяет. */
  async compare(d: Draft, name: string): Promise<{ box: Box; before: Shot; after: Shot | null } | null> {
    const popup = d.targets.length === 1 && d.targets[0] === this.overlay; await this.reset(!popup);
    const pageH = Math.max(await this.call<number>('height'), SIZE[this.device].height), marks = (await Promise.all(d.targets.map(t => this.call<Box | null>('box', t)))).filter((b): b is Box => !!b && b.y < MAX_H);
    if (!marks.length) return null;
    const first = d.patch[0], gap = d.patch.length > 0 && d.patch.every(p => p.op === 'insert') && first.op === 'insert' ? first.where : null;
    const frame = (await Promise.all((d.frame ?? []).map(t => this.call<Box | null>('box', t)))).filter((b): b is Box => !!b);
    const c = this.crop([...marks, ...frame], pageH), before: Shot = { file: await this.save(`${name}-a.webp`, await this.raw(c)), w: c.w, h: c.h, ...(gap
      ? { gap: true, marks: [{ x: marks[0].x - c.x, y: clamp((gap === 'after' ? marks[0].y + marks[0].h + 7 : marks[0].y - 7) - c.y, 2, c.h - 2), w: marks[0].w, h: 0 }] }
      : { marks: this.relative(marks, c) }) };
    let after: Shot | null = null;
    if (d.patch.length) {
      const boxes = await this.call<Box[]>('apply', d.patch), afterH = Math.max(await this.call<number>('height'), SIZE[this.device].height);
      const inside = !boxes.length || boxes.every(b => b.y >= c.y && b.y + b.h <= c.y + c.h), a = inside ? { ...c, h: Math.max(240, Math.min(c.h, afterH - c.y)) } : { ...this.crop(boxes, afterH, c.h), x: c.x, w: c.w };
      after = { file: await this.save(`${name}-b.webp`, await this.raw(a)), w: a.w, h: a.h, marks: this.relative(boxes, a) };
    }
    await this.reset(); return { box: union(marks), before, after };
  }
  image() { return this.full; }

  /** Бледный текст сверяем с самим снимком: стили не видят картинок, подложек и анимаций. Где пиксели спорят со стилями, контраст считаем неизвестным. */
  async verify(s: Scan) {
    if (!this.full) return; const low = s.els.filter(e => e.contrast !== null && e.contrast < 4.5 && e.role !== 'image').slice(0, 300); if (!low.length) return;
    const { data, info } = await sharp(this.full).removeAlpha().raw().toBuffer({ resolveWithObject: true }), k = info.width / s.w;
    for (const e of low) if (!paints(data, info.width, info.height, { x: e.x * k, y: e.y * k, w: e.w * k, h: e.h * k }, e)) e.contrast = null;
  }
}
