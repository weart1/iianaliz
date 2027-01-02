import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reportSignup, signupEvent, signupId } from '../src/server/ads';

const req = (cookie: string) => new Request('https://app.example/x', { headers: { cookie } }), OK = 'upvertly_ads=1; __oppref=abc%3D%3D; __obref=123e4567-e89b-42d3-a456-426614174000';
let sent: { url: string; key: string; body: { validate_only: boolean; events: Record<string, unknown>[] } }[] = [], answers: number[] = [];
beforeEach(() => {
  sent = []; answers = []; Object.assign(process.env, { APP_HOST: 'app.example', OPENAI_ADS_KEY: 'k' });
  vi.stubGlobal('fetch', async (url: string, o: { headers: Record<string, string>; body: string }) => { sent.push({ url, key: o.headers.authorization, body: JSON.parse(o.body) }); return new Response('{}', { status: answers.shift() ?? 200 }); });
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.APP_HOST; delete process.env.OPENAI_ADS_KEY; });

it('событие уходит с меткой объявления и без личных данных', async () => {
  const id = signupId(); expect(await reportSignup(req(OK), id)).toBe(true); expect(sent).toHaveLength(1); expect(sent[0].url).toBe('https://bzr.openai.com/v1/events?pid=XYvodv8gj5ESqwRQZ3cX82'); expect(sent[0].key).toBe('Bearer k');
  expect(sent[0].body).toEqual({ validate_only: false, events: [{ id, type: 'registration_completed', timestamp_ms: expect.any(Number), oppref: 'abc==', source_url: 'https://app.example/signup', action_source: 'web', user: { obref: '123e4567-e89b-42d3-a456-426614174000' }, data: { type: 'customer_action' } }] });
});
it('без согласия или ключа ничего не отправляем', async () => {
  expect(signupEvent(req('__oppref=abc'), 'x')).toBeNull(); expect(await reportSignup(req('upvertly_ads=0; __oppref=abc'), 'x')).toBe(false); delete process.env.OPENAI_ADS_KEY; expect(await reportSignup(req(OK), 'x')).toBe(false); expect(sent).toEqual([]);
});
it('сбой повторяется с тем же номером, неверный ключ нет', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {}); answers = [500, 429, 200]; expect(await reportSignup(req(OK), 'a', [0, 1, 1])).toBe(true); expect(sent.map(s => s.body.events[0].id)).toEqual(['a', 'a', 'a']);
  sent = []; answers = [401]; expect(await reportSignup(req(OK), 'b', [0, 1, 1])).toBe(false); expect(sent).toHaveLength(1);
});
