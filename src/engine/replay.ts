import type { Tunes } from './brain';
import type { Device, Finding, Kind, Profile, Result, Scan } from './types';
import { ALL_RULES, mismatch, runRules, type Page } from './rules';
import { quizRules, type Option, type Step } from './quiz';

/** Сохранённый экран: по нему новую версию можно проверить, не открывая сайт заново. */
export type Snap = { n: number; page: Page; scan: Scan; options?: Option[]; role?: Step['role'] };
export type Meta = { kind: Kind; device: Device; profile: Profile };

/** Что именно оценивает эксперт. finding: совет показан, passed: проверка прошла, failed: не прошла, но совета с картинкой нет. */
export type Target = { key: string; rule: string; screen: number | null; state: 'finding' | 'passed' | 'failed'; name: string; finding?: Finding };

/** Короткий отпечаток текста: по нему находим тот же элемент в другой версии. */
export function print(s: string) { let h = 5381; for (const c of s.toLowerCase().replace(/\s+/g, ' ').trim()) h = (h * 33 ^ c.codePointAt(0)!) >>> 0; return h.toString(36); }
export const aiKey = (n: number, text: string) => `ai-text@${n}#${print(mask(text))}`;

/** Почта и телефоны посетителей и владельцев в материал для проверки не попадают. */
export const mask = (s: string) => s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[адрес скрыт]').replace(/(\+|\b8[ (-])\d?[\d ()-]{8,}\d/g, '[номер скрыт]');
export const clean = (s: Snap): Snap => ({ ...s, scan: { ...s.scan, text: mask(s.scan.text), blocks: s.scan.blocks.map(b => ({ ...b, name: mask(b.name), text: mask(b.text) })), els: s.scan.els.map(e => ({ ...e, text: mask(e.text) })) }, options: s.options?.map(o => ({ ...o, text: mask(o.text) })) });

export function targetsOf(r: Result): Target[] {
  const out: Target[] = r.findings.map(f => ({ key: f.key ?? `${f.rule}@${f.screen}`, rule: f.rule, screen: f.screen, state: 'finding', name: f.title, finding: f }));
  for (const c of r.checks) {
    const key = `${c.rule}@${c.at ?? '*'}`; if (out.some(t => t.key === key) || !c.ok && out.some(t => t.rule === c.rule && (c.at === undefined || t.screen === c.at))) continue;
    out.push({ key, rule: c.rule, screen: c.at ?? null, state: c.ok ? 'passed' : 'failed', name: c.name });
  }
  return out;
}

/** Прогоняет проверки по сохранённым экранам и возвращает ключи всех найденных проблем. */
export function replay(snaps: Snap[], m: Meta, tune: Tunes, only?: string): Set<string> {
  const hit = new Set<string>(), skip = only ? ALL_RULES.map(r => r.id).filter(r => r !== only) : [], list = [...snaps].sort((a, b) => a.n - b.n), ctx = (s: Snap) => ({ scan: s.scan, profile: m.profile, device: m.device, page: s.page, tune });
  for (const s of list) for (const c of runRules(ctx(s), skip).checks) if (!c.ok) { hit.add(`${c.rule}@${s.n}`); if (m.kind === 'quiz') hit.add(`${c.rule}@*`); }
  if (m.kind === 'quiz') {
    if (!list.length || only && !only.startsWith('quiz-')) return hit; const r = quizRules(list.map(s => ({ scan: s.scan, options: s.options ?? [], role: s.role ?? 'question' })), m.profile, tune);
    r.checks.forEach(c => { if (!c.ok) hit.add(`${c.rule}@*`); }); r.drafts.forEach(d => hit.add(`${d.draft.rule}@${d.at}`));
  } else if (!tune.promise?.off && (!only || only === 'promise')) for (const s of list) { const prev = list.find(p => p.n === s.n - 1); if (prev && mismatch(ctx(prev), ctx(s))) hit.add(`promise@${s.n}`); }
  return hit;
}
