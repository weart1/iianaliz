// Выдуманные сайты с заранее известной правдой. Нужны тестам и витрине: на них видно, учится ли платформа на самом деле.
import type { Profile, Scan, El, Result } from '../src/engine/types';
import type { Meta, Snap } from '../src/engine/replay';
import { runRules } from '../src/engine/rules';
import { ready } from '../src/engine/analyze';

const MARKETS = [['Польша', 'Кофе в зёрнах', 'zł', 6200], ['Германия', 'Уход за кожей', '€', 2900], ['Казахстан', 'Курсы английского', '₸', 320000]] as const;
const BRANDS = 'Альта Брук Вега Гамма Дельта Ерика Жива Зенит Искра Кедр Лайм Марта Нева Орион Пульс Рондо Сойка Терра Умка Фрея Холм Циан Чайка Шафран Эхо Юнона Ясень Бирюза Лотос Маяк'.split(' ');
/** Как решают выдуманные эксперты: длинным они считают абзац от 65 слов, неудобной кнопку ниже 34 px, а честная срочность их не смущает. */
export const TRUTH = { wall: (words: number) => words > 62, tap: (h: number) => h < 33, headline: (words: number) => words > 14, urgency: (i: number) => i % 3 === 0 };
export type LabSite = { host: string; title: string; profile: Profile; snap: Snap; meta: Meta; truth: Record<string, boolean> };

export function labSite(i: number): LabSite {
  const [country, product, currency, income] = MARKETS[i % 3], brand = BRANDS[i % BRANDS.length] + (i >= BRANDS.length ? ` ${Math.floor(i / BRANDS.length) + 1}` : ''), host = `lab-${i + 1}.example`;
  // Значения идут с разным шагом, чтобы на каждом сайте складывалась своя смесь.
  const wall = 28 + i * 17 % 60, tap = 24 + i * 7 % 23, head = 6 + i * 5 % 14, urgent = i % 2 === 0; let n = 0;
  const el = (p: Partial<El>): El => ({ id: `e${++n}`, block: 'b1', tag: 'p', text: '', size: 16, weight: 400, role: 'text', contrast: 12, color: '#111111', bg: '#ffffff', filled: false, type: '', name: '', required: false, form: '', nav: false, fixed: false, x: 20, y: n * 120, w: 350, h: 40, ...p });
  const fill = (start: string, k: number) => [...start.split(' '), ...Array.from({ length: 100 }, (_, j) => ['каждый', 'день', 'вместе', 'с', 'вами', 'без', 'спешки', 'и', 'лишних', 'слов.'][j % 10])].slice(0, k).join(' ');
  const els = [el({ role: 'h1', tag: 'h1', size: 30, text: fill(`${product} бренда ${brand}`, Math.max(head, product.split(' ').length + 2)) }), el({ text: `Отзывы: рейтинг 4,8. Цена ${Math.round(income * .02)} ${currency} в месяц` }), el({ role: 'action', tag: 'a', filled: true, h: 48, text: 'Выбрать свой набор' }), el({ text: fill('Мы собираем всё', wall), h: 200 }), el({ role: 'action', tag: 'a', h: tap, y: 1100, block: 'b2', text: 'Посмотреть состав' }), ...(urgent ? [el({ y: 1300, block: 'b2', text: 'Осталось всего 3 набора!' })] : [])];
  const block = (id: string, name: string, y: number) => ({ id, tag: 'section', name, text: '', x: 0, y, w: 390, h: 900 }), scan: Scan = { w: 390, h: 1900, view: 780, title: brand, text: els.map(e => e.text).join(' '), blocks: [block('b1', 'Первый экран', 0), block('b2', 'Состав', 900)], els, overlay: null, progress: false };
  const profile: Profile = { name: brand, product, offer: '', country, language: 'Русский', audience: '', price: Math.round(income * .02), period: 'в месяц', currency, income, culture: '' };
  const count = (s: string) => s.split(' ').length;
  return { host, title: `Лендинг «${brand}»`, profile, snap: { n: 0, page: 'landing', scan }, meta: { kind: 'landing', device: 'phone', profile }, truth: { wall: TRUTH.wall(count(els[3].text)), tap: TRUTH.tap(tap), headline: TRUTH.headline(count(els[0].text)), ...(urgent ? { urgency: TRUTH.urgency(i) } : {}), price: false, trust: false } };
}
/** Разбор выдуманного сайта по правилам, без браузера и снимков. */
export function labResult(s: LabSite, tune = {}): Result {
  const r = runRules({ ...s.meta, scan: s.snap.scan, page: 'landing', tune }), box = { x: 20, y: 100, w: 350, h: 40 }, shot = { file: 'none.webp', w: 390, h: 400, marks: [] }, checks = r.checks.map(c => ({ ...c, at: 0 }));
  return { screens: [{ n: 0, title: s.title, url: `https://${s.host}/`, file: '', w: 390, h: 1900, view: 780, visits: null, role: 'step' }], checks, ready: ready(checks), ai: 'off', notes: [], version: 1,
    findings: r.drafts.map(({ targets: _t, patch: _p, frame: _f, ...d }, i) => ({ ...d, key: `${d.rule}@0`, id: `s0-${i + 1}`, n: i + 1, screen: 0, status: 'new', where: '', box, before: shot, after: null })) };
}

type Sql = (text: string, params?: unknown[]) => Promise<unknown[]>;
/** Кладёт готовый разбор выдуманного сайта в базу, как будто его закончила очередь. */
export async function labRun(sql: Sql, saveSnap: (run: string, s: Snap) => Promise<unknown>, s: LabSite, i: number, at = new Date()) {
  const id = `1ab${String(i).padStart(13, '0')}`;
  await sql("insert into runs(id,project_id,kind,device,title,steps,profile,state,result,version,created_at,finished_at) values ($1,'main','landing','phone',$2,$3,$4,'done',$5,1,$6::timestamptz,$6::timestamptz + interval '11 seconds')", [id, s.title, JSON.stringify([{ title: 'Лендинг', url: `https://${s.host}/`, visits: null }]), JSON.stringify(s.profile), JSON.stringify(labResult(s)), at.toISOString()]);
  await saveSnap(id, s.snap); return id;
}
