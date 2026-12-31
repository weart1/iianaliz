import { describe, expect, it } from 'vitest';
import { marketLines } from '../src/engine/brief';
import { DEMO_PROFILE } from '../src/engine/demo';
import { ProfileIn, RunIn } from '../src/server/http';
import { LANGS, PLACES, findLangs, findPlaces, placeOf } from '../src/ui/places';

describe('объяснение и страны', () => {
  it('объяснение принимается с анализом, но не попадает в общий профиль', () => {
    const run = { kind: 'funnel', device: 'phone', title: '', steps: [{ title: 'а', url: 'https://a.example' }] };
    expect(RunIn.parse({ ...run, about: '  суть  ' })).toMatchObject({ about: 'суть' }); expect(RunIn.parse(run)).toMatchObject({ about: '' });
    expect(() => RunIn.parse({ ...run, about: 'я'.repeat(4001) })).toThrow(); expect(ProfileIn.parse({ about: 'суть' })).not.toHaveProperty('about');
    expect(marketLines({ ...DEMO_PROFILE, about: 'первый шаг\nвторой' }).at(-1)).toBe('How it works, in the company’s words: первый шаг второй');
  });
  it('у каждой страны есть флаг, валюта и известные языки', () => { for (const p of PLACES) { expect(p.flag).toMatch(/^<svg/); expect(p.currency.length).toBeGreaterThan(0); for (const l of p.langs) expect(LANGS.map(x => x[0])).toContain(l); } });
  it('ищет по-английски, по-русски и по коду', () => { expect(findPlaces('гер')[0].code).toBe('DE'); expect(findPlaces('Germ')[0].code).toBe('DE'); expect(findPlaces('us')[0].code).toBe('US'); expect(findLangs('deut')[0][0]).toBe('German'); expect(placeOf(' poland ')?.code).toBe('PL'); expect(placeOf('Польша')?.code).toBe('PL'); expect(placeOf('')).toBeUndefined(); });
});
