import { describe, expect, it } from 'vitest';
import { answers, compare, gates, kappa, learn, verdict, type Example, type Pages } from '../src/engine/learn';
import { aiKey, clean, mask, replay, targetsOf } from '../src/engine/replay';
import { factsFor, runRules } from '../src/engine/rules';
import { pickSamples } from '../src/engine/brain';
import { labResult, labSite } from '../scripts/lab';

const DAY = 86_400_000, sites = Array.from({ length: 48 }, (_, i) => labSite(i)), pages: Pages = new Map(sites.map(s => [s.host, { snaps: [s.snap], meta: s.meta }]));
const ex = (from: typeof sites): Example[] => from.flatMap(s => Object.entries(s.truth).map(([rule, expected]) => ({ run: s.host, key: `${rule}@0`, rule, expected, site: s.host, country: s.profile.country, niche: s.profile.product })));
const train = ex(sites.filter((_, i) => i % 4 !== 3)), exam = ex(sites.filter((_, i) => i % 4 === 3));

describe('решение экспертов', () => {
  it('двое согласны, двое спорят, третий решает', () => {
    expect(verdict([], false).state).toBe('open'); expect(verdict([{ member: 1, expected: true, at: 0 }], false).state).toBe('second');
    expect(verdict([{ member: 1, expected: true, at: 0 }, { member: 2, expected: true, at: 1 }], false)).toEqual({ state: 'done', expected: true, trust: 'high' });
    const two = [{ member: 1, expected: true, at: 0 }, { member: 2, expected: false, at: 1 }]; expect(verdict(two, false).state).toBe('dispute'); expect(verdict([...two, { member: 3, expected: false, at: 2 }], false)).toEqual({ state: 'done', expected: false, trust: 'high' });
  });
  it('один человек подтверждает себя только через сутки, и доверие ниже', () => {
    const one = (at: number, expected = true) => [{ member: 1, expected: true, at: 0 }, { member: 1, expected, at }];
    expect(verdict(one(DAY / 2), true).state).toBe('second'); expect(verdict(one(DAY), true)).toEqual({ state: 'done', expected: true, trust: 'medium' }); expect(verdict(one(DAY, false), true).state).toBe('second'); expect(verdict(one(DAY), false).state).toBe('second');
  });
  it('каппа отличает согласие от случайности', () => { expect(kappa([[true, true], [false, false]])).toBe(1); expect(kappa([[true, true], [true, false], [false, true], [false, false]])).toBe(0); expect(kappa([])).toBeNull(); });
});
describe('повтор по сохранённым экранам', () => {
  it('даёт те же ответы, что и сам разбор', () => { for (const s of sites) { const r = labResult(s), hit = replay([s.snap], s.meta, {}); for (const t of targetsOf(r)) expect(hit.has(t.key), `${s.host} ${t.key}`).toBe(t.state !== 'passed'); } });
  it('скрывает почту и телефон, но не трогает цену', () => { expect(mask('Пишите anna@shop.pl или +48 600 100 200')).toBe('Пишите [адрес скрыт] или [номер скрыт]'); expect(mask('Всего 1 290 000 ₸')).toBe('Всего 1 290 000 ₸'); expect(clean(sites[0].snap).scan.text).toBe(sites[0].snap.scan.text); expect(aiKey(0, 'a@b.pl')).toBe(aiKey(0, mask('a@b.pl'))); });
});
describe('обучение', () => {
  const { tune, changes } = learn(train, pages, {});
  it('находит пороги, по которым на самом деле судят эксперты', () => { expect(tune.wall?.limit).toBeGreaterThanOrEqual(55); expect(tune.wall?.limit).toBeLessThanOrEqual(65); expect(tune.tap?.limit).toBeGreaterThanOrEqual(30); expect(tune.tap?.limit).toBeLessThanOrEqual(34); expect(tune.headline).toBeUndefined(); });
  it('выключает проверку, которая чаще ошибается', () => { expect(tune.urgency?.off).toBe(true); expect(changes.map(c => c.rule).sort()).toEqual(['tap', 'urgency', 'wall']); expect(changes.every(c => c.fixed > c.broke)).toBe(true); });
  it('молчит, когда примеров мало или они с одного сайта', () => { expect(learn(train.slice(0, 12), pages, {}).changes).toEqual([]); expect(learn(train.map(e => ({ ...e, site: 'one' })), pages, {}).changes).toEqual([]); });
  it('новая версия точнее на сайтах, которых не видела', () => {
    const s = compare(exam, answers(exam, pages, {}), answers(exam, pages, tune)); expect(s.sites).toBe(12); expect(s.now).toBeGreaterThan(s.was); expect(s.low).toBeGreaterThan(0); expect(gates(s, null, false).every(g => g.ok)).toBe(true);
    expect(compare(exam, answers(exam, pages, {}), answers(exam, pages, tune))).toEqual(s);
  });
  it('экзамен не пропускает пустые, случайные и вредные изменения', () => {
    const was = answers(exam, pages, {}), same = gates(compare(exam, was, was), null, false); expect(same.find(g => g.name.startsWith('Стало'))!.ok).toBe(false);
    const bad = exam.map((e, i) => e.country === 'Польша' ? !e.expected : was[i]); expect(gates(compare(exam, was, bad), null, false).find(g => g.name.startsWith('Ни один'))!.ok).toBe(false);
    expect(gates(compare(exam.slice(0, 20), was.slice(0, 20), was.slice(0, 20)), null, false)[0].ok).toBe(false); expect(gates(compare(exam, was, exam.map(e => e.expected)), null, true).find(g => g.name.includes('Claude'))!.ok).toBe(false);
  });
});
it('настройки версии меняют настоящий разбор', () => {
  const s = sites.find(s => s.truth.wall === false && labResult(s).findings.some(f => f.rule === 'wall'))!, c = { ...s.meta, scan: s.snap.scan, page: 'landing' as const };
  expect(runRules({ ...c, tune: { wall: { limit: 90 } } }).drafts.map(d => d.rule)).not.toContain('wall'); expect(runRules({ ...c, tune: { wall: { off: true } } }).checks.map(d => d.rule)).not.toContain('wall'); expect(runRules({ ...c, tune: { wall: { level: 'high' } } }).drafts.find(d => d.rule === 'wall')!.level).toBe('high');
});
it('факт виден только на своём рынке, а образцы идут от ближнего рынка', () => {
  const f = { rule: 'price', text: 'Факт', country: 'Польша', language: '', niche: '', source: { name: 'И', url: 'https://i.example' } }; expect(factsFor('price', sites[0].profile, [f])).toHaveLength(1); expect(factsFor('price', sites[1].profile, [f])).toHaveLength(0); expect(factsFor('trust', sites[0].profile, [f])).toHaveLength(0);
  const smp = (ok: boolean, country: string) => ({ ok, country, niche: '', was: '', advice: '', fix: '' }), all = [...Array(9)].map((_, i) => smp(i % 3 > 0, i > 6 ? 'Польша' : 'Чехия')); expect(pickSamples(all, 'Польша', '')).toHaveLength(8); expect(pickSamples(all, 'Польша', '')[0].country).toBe('Польша'); expect(pickSamples(all, 'Польша', '').some(s => !s.ok)).toBe(true);
});
