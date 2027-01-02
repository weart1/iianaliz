import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

type R = Record<string, (req: Request, c: { params: Promise<never> }) => Promise<Response>>;
let dir = '', sql: typeof import('../src/server/db').sql, acc: typeof import('../src/server/accounts'); const api: Record<string, R> = {}, mails: string[] = []; let claims: Record<string, unknown> = {}, git: { me?: object; mails?: unknown; token?: object; sent?: URLSearchParams } = {};
beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-acc-')); delete process.env.DATABASE_URL; delete process.env.ANTHROPIC_API_KEY;
  Object.assign(process.env, { DATA_DIR: dir, DB_MEMORY: '1', APP_HOST: 'app.example', GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec', GITHUB_CLIENT_ID: 'gid', GITHUB_CLIENT_SECRET: 'gsec', RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.c' });
  (globalThis as { __worker?: boolean }).__worker = true; // Разборы здесь не нужны, проверяем только доступ.
  vi.stubGlobal('fetch', async (u: string, o: { body: string | URLSearchParams }) => { if (u.includes('resend')) { mails.push(JSON.parse(o.body as string).text.match(/#t=(\S+)/)[1]); return Response.json({}); } if (u.includes('github.com/login')) { git.sent = o.body as URLSearchParams; return Response.json(git.token ?? { access_token: 't' }); } if (u.endsWith('/user/emails')) return Response.json(git.mails); if (u.endsWith('api.github.com/user')) return Response.json(git.me); return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` }); });
  ({ sql } = await import('../src/server/db')); acc = await import('../src/server/accounts');
  api.auth = await import('../src/app/api/auth/[step]/route') as unknown as R; api.runs = await import('../src/app/api/runs/route') as unknown as R; api.run = await import('../src/app/api/runs/[id]/route') as unknown as R; api.file = await import('../src/app/api/files/[run]/[file]/route') as unknown as R; api.project = await import('../src/app/api/project/route') as unknown as R; api.account = await import('../src/app/api/account/route') as unknown as R; api.products = await import('../src/app/api/products/route') as unknown as R; api.feedback = await import('../src/app/api/feedback/route') as unknown as R; api.consent = await import('../src/app/api/consent/route') as unknown as R;
});
afterAll(async () => { vi.unstubAllGlobals(); delete process.env.APP_HOST; await rm(dir, { recursive: true, force: true }); });
const hit = (r: string, method: string, ck = '', body?: unknown, params: object = {}, q = '') => api[r][method](new Request(`https://app.example/x${q}`, { method, headers: { cookie: ck, 'x-forwarded-for': '9.9.9.9' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params as never) });
const ck = (r: Response, n = 'upvertly_session') => r.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith(`${n}=`))!;
const byMail = async (email: string, url = '') => { expect((await hit('auth', 'POST', '', { email, url }, { step: 'email' })).status).toBe(200); return hit('auth', 'POST', '', { token: mails.at(-1) }, { step: 'verify' }); };
async function byGoogle(over: object, keep = true) {
  const s = await hit('auth', 'GET', '', undefined, { step: 'google' }), q = new URL(s.headers.get('location')!).searchParams; claims = { iss: 'https://accounts.google.com', aud: 'cid', exp: Date.now() / 1000 + 60, nonce: q.get('nonce'), email_verified: true, ...over };
  return hit('auth', 'GET', keep ? ck(s, 'upvertly_oauth') : '', undefined, { step: 'callback' }, `?code=c&state=${q.get('state')}`);
}
async function byGit(id: number, email: string, over: typeof git & { state?: string; way?: string } = {}) {
  const s = await hit('auth', 'GET', '', undefined, { step: over.way ?? 'github' }, '?url=https%3A%2F%2Ffirm.example%2Fa'), q = new URL(s.headers.get('location')!).searchParams; git = { me: { id, name: null, login: 'dev' }, mails: [{ email: 'old@firm.example', primary: false, verified: true }, { email, primary: true, verified: true }], ...over };
  return { q, r: await hit('auth', 'GET', ck(s, 'upvertly_oauth'), undefined, { step: 'github-callback' }, `?code=c&state=${over.state ?? q.get('state')}`) };
}

describe('регистрация', () => {
  let a = '', b = '', run = '';
  it('без входа данные закрыты', async () => { for (const [r, m] of [['runs', 'GET'], ['project', 'GET'], ['consent', 'GET'], ['account', 'GET'], ['account', 'DELETE']]) expect((await hit(r, m)).status, r).toBe(401); expect((await hit('runs', 'POST', 'upvertly_session=nope', { demo: 'quiz' })).status).toBe(401); });
  it('ссылка из письма работает один раз и начинает разбор', async () => {
    const r = await byMail('Ann@Firm.example', 'https://firm.example/'); a = ck(r); const { to } = await r.json(); expect(to).toMatch(/^\/run\/[a-f0-9]{16}$/); run = to.slice(5); expect(r.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Lax.*Secure/);
    expect((await hit('auth', 'POST', '', { token: mails.at(-1) }, { step: 'verify' })).status).toBe(400); expect(await (await hit('account', 'GET', a)).json()).toEqual({ email: 'ann@firm.example', hosted: true });
  });
  it('метка нового кабинета ставится только при регистрации', async () => { const e = 'fresh@firm.example'; expect(ck(await byMail(e), 'upvertly_new')).toMatch(/^upvertly_new=signup_[a-f0-9]{24}$/); expect(ck(await byMail(e), 'upvertly_new')).toBeUndefined(); });
  it('чужой разбор и снимок не открыть, не изменить и не удалить', async () => {
    b = ck(await byGoogle({ sub: '1', email: 'bob@gmail.com' })); await mkdir(path.join(dir, 'shots', run), { recursive: true }); await writeFile(path.join(dir, 'shots', run, 'screen-0.webp'), 'x'); const f = { run, file: 'screen-0.webp' };
    expect((await hit('file', 'GET', a, undefined, f)).status).toBe(200); expect((await hit('file', 'GET', b, undefined, f)).status).toBe(404); expect((await hit('file', 'GET', '', undefined, f)).status).toBe(404);
    expect((await hit('run', 'GET', a, undefined, { id: run })).status).toBe(200); expect((await hit('run', 'GET', b, undefined, { id: run })).status).toBe(404); expect((await hit('run', 'DELETE', b, undefined, { id: run })).status).toBe(404); await sql("update runs set state='failed' where id=$1", [run]); expect((await hit('run', 'POST', b, { action: 'retry' }, { id: run })).status).toBe(404);
    expect(await (await hit('runs', 'GET', b)).json()).toEqual([]); expect(await (await hit('runs', 'GET', a)).json()).toHaveLength(1);
    await hit('project', 'PUT', a, { product: 'Чай' }); expect((await (await hit('project', 'GET', b)).json()).product).toBe('');
  });
  it('согласие одного клиента не открывает другого', async () => { await hit('consent', 'PUT', b, { allowed: true }); expect((await (await hit('consent', 'GET', b)).json()).allowed).toBe(true); expect((await (await hit('consent', 'GET', a)).json()).allowed).toBe(false); });
  it('Google проверяется: чужое окно, чужое приложение, чужой ключ, неподтверждённая почта', async () => {
    for (const p of [byGoogle({ sub: '2', email: 'x@gmail.com' }, false), byGoogle({ sub: '2', email: 'x@gmail.com', aud: 'other' }), byGoogle({ sub: '2', email: 'x@gmail.com', nonce: 'z' }), byGoogle({ sub: '2', email: 'x@gmail.com', exp: 1 }), byGoogle({ sub: '2', email: 'x@gmail.com', email_verified: false }), byGoogle({ sub: '2', email: 'ann@firm.example' })]) { const r = await p; expect(r.headers.get('location')).toContain('/login?error='); expect(ck(r)).toBeUndefined(); }
    const r = await byGoogle({ sub: '3', email: 'ann@firm.example', hd: 'firm.example' }); expect(await (await hit('runs', 'GET', ck(r))).json()).toHaveLength(1);
  });
  it('GitHub: вход, повторный вход и отказы', async () => {
    expect(await (await hit('auth', 'GET', '', undefined, { step: 'options' })).json()).toEqual({ google: true, github: true, email: true });
    const { q, r } = await byGit(7, 'Dev@Firm.example'), { createHash } = await import('node:crypto'); expect(q.get('redirect_uri')).toBe('https://app.example/api/auth/github-callback'); expect(q.get('scope')).toBe('user:email'); expect(createHash('sha256').update(git.sent!.get('code_verifier')!).digest('base64url')).toBe(q.get('code_challenge'));
    expect(r.headers.get('location')).toMatch(/^https:\/\/app\.example\/run\/[a-f0-9]{16}$/); expect(await (await hit('account', 'GET', ck(r))).json()).toEqual({ email: 'dev@firm.example', hosted: true });
    // Сменил почту на GitHub: кабинет тот же.
    const again = (await byGit(7, 'new@firm.example')).r; expect((await (await hit('account', 'GET', ck(again))).json()).email).toBe('dev@firm.example'); expect(await sql("select 1 from accounts where email in ('new@firm.example','old@firm.example')")).toEqual([]);
    const no = async (p: ReturnType<typeof byGit>, why: string) => { const { r } = await p; expect(decodeURIComponent(r.headers.get('location')!)).toContain(`/login?error=${why}`); expect(ck(r)).toBeUndefined(); };
    await no(byGit(8, 'x@y.example', { state: 'чужое' }), 'GitHub sign-in was cancelled'); await no(byGit(8, 'x@y.example', { way: 'google' }), 'GitHub sign-in was cancelled'); await no(byGit(8, 'x@y.example', { token: { error: 'bad_verification_code' } }), 'GitHub sign-in did not work');
    await no(byGit(8, 'x@y.example', { mails: [{ email: 'x@y.example', primary: true, verified: false }, { email: 'z@y.example', primary: false, verified: true }] }), 'Your main GitHub email is not verified');
    await no(byGit(8, 'bob@gmail.com'), 'This email already has an account. Sign in with Google.'); await no(byGit(8, 'dev@firm.example'), 'This email already has an account. Sign in with an email link.');
    const g = await byGoogle({ sub: '9', email: 'dev@firm.example' }); expect(decodeURIComponent(g.headers.get('location')!)).toContain('Sign in with GitHub.');
    await sql("delete from accounts where email='dev@firm.example'");
  });
  it('все призывы на главной ведут на регистрацию', async () => {
    const html = await (await import('node:fs/promises')).readFile('public/landing.html', 'utf8'), links = [...html.matchAll(/<a class="b[ "][^>]*>/g)].map(m => m[0]); expect(links.length).toBeGreaterThanOrEqual(15); for (const l of links) expect(l).toContain('href="/signup"');
  });
  it('пределы: на Free два сразу, суточный предел, пять писем в час', async () => {
    const s = () => hit('runs', 'POST', b, { demo: 'quiz' }); for (let i = 0; i < 2; i++) expect((await s()).status).toBe(201); expect((await (await s()).json()).error).toContain('allows 2 in the queue');
    await sql("update runs set state='failed'"); await sql("insert into starts select id, 'x', 0 from accounts, generate_series(1,48) where email='bob@gmail.com'"); expect((await (await s()).json()).error).toContain('50 analyses'); await sql("delete from starts where run_id='x'");
    for (let i = 0; i < 5; i++) await hit('auth', 'POST', '', { email: 'c@d.example' }, { step: 'email' }); expect((await hit('auth', 'POST', '', { email: 'C@d.example' }, { step: 'email' })).status).toBe(400);
  });
  it('страницы считаются по тарифу, удаление их не возвращает, неудача возвращает', async () => {
    const go = (n: number) => hit('runs', 'POST', b, { kind: 'funnel', device: 'phone', steps: Array.from({ length: n }, (_, i) => ({ url: `https://firm.example/${i}` })) }), used = async () => (await (await hit('products', 'GET', b)).json()).plan.used;
    expect((await (await go(4)).json()).error).toContain('you have 3 left'); const { id } = await (await go(2)).json(); expect(await used()).toBe(2); await hit('run', 'DELETE', b, undefined, { id }); expect(await used()).toBe(2); expect((await go(2)).status).toBe(400);
    const x = await (await go(1)).json(); expect(await used()).toBe(3); await sql("update runs set state='failed'"); const over = await go(1); expect(over.status).toBe(402); expect(await over.json()).toEqual({ error: expect.stringContaining('3 free pages'), upgrade: true }); expect((await hit('runs', 'POST', b, { demo: 'quiz' })).status).toBe(201); await sql("update runs set state='failed'"); await (await import('../src/server/products')).refund(x.id); expect(await used()).toBe(2); await sql("update runs set state='failed'");
    await sql("update accounts set plan='pro' where email='bob@gmail.com'"); await sql("update starts set at = now() - interval '40 days'"); expect(await used()).toBe(0);
  });
  it('предел Claude и общий бюджет останавливают бесплатный тариф, учебные примеры работают', async () => {
    const c = ck(await byMail('cap@firm.example')), one = () => hit('runs', 'POST', c, { kind: 'landing', device: 'phone', steps: [{ url: 'https://firm.example/' }] }), demo = () => hit('runs', 'POST', c, { demo: 'quiz' }), idle = () => sql("update runs set state='failed'"), put = (usd: number, who: string) => sql(`insert into usage(what,version,input,output,usd,account_id) values ('run',1,0,0,$1,${who})`, [usd]), me = "(select id from accounts where email='cap@firm.example')";
    await put(1.6, me); expect((await (await one()).json()).error).toContain('Claude limit of the Free plan'); expect((await demo()).status).toBe(201); await idle();
    await sql("update accounts set plan='starter' where email='cap@firm.example'"); expect((await one()).status).toBe(201); await idle(); await sql("update accounts set plan='free' where email='cap@firm.example'"); await sql('delete from usage');
    process.env.AI_BUDGET_USD = '10'; await put(11, 'null'); expect((await (await one()).json()).error).toContain('paused until the 1st'); delete process.env.AI_BUDGET_USD; await sql('delete from usage'); expect((await one()).status).toBe(201); await idle();
    await sql(`insert into starts select id, 'z', 0 from accounts, generate_series(1,5) where email='cap@firm.example'`); expect((await (await one()).json()).error).toContain('includes 5 analyses a day'); expect((await demo()).status).toBe(201); await idle();
    await sql("delete from accounts where email='cap@firm.example'");
  });
  it('отзыв просим один раз, после двух своих готовых анализов', async () => {
    const c = ck(await byMail('fb@firm.example')), d = ck(await byMail('fb2@firm.example')), ask = async (k: string) => (await (await hit('feedback', 'GET', k)).json()).ask, one = (k: string) => hit('runs', 'POST', k, { kind: 'landing', device: 'phone', steps: [{ url: 'https://firm.example/' }] }), idle = () => sql("update runs set state='done'"), { refund } = await import('../src/server/products');
    expect((await hit('feedback', 'GET', '')).status).toBe(401); await hit('runs', 'POST', c, { demo: 'quiz' }); await idle(); await one(c); await idle(); expect(await ask(c)).toBe(false); const bad = await (await one(c)).json(); await refund(bad.id); await idle(); expect(await ask(c)).toBe(false);
    await one(c); expect(await ask(c)).toBe(false); await idle(); expect(await ask(c)).toBe(true); expect(await ask(d)).toBe(false);
    expect((await hit('feedback', 'POST', c, { want: ' ', improve: '' })).status).toBe(400); expect(await ask(c)).toBe(true); expect((await hit('feedback', 'POST', c, { want: 'Compare pages', improve: '' })).status).toBe(200); expect(await ask(c)).toBe(false);
    await one(d); await idle(); await one(d); await idle(); expect(await ask(d)).toBe(true); await hit('feedback', 'POST', d, { skip: true }); expect(await ask(d)).toBe(false);
    expect(await sql('select want, improve from feedback')).toEqual([{ want: 'Compare pages', improve: '' }]); await sql("delete from accounts where email like 'fb%@firm.example'"); expect(await sql('select 1 from feedback')).toEqual([]);
  });
  it('цены и лимиты на лендинге совпадают с настоящими', async () => {
    const { PLANS } = await import('../src/engine/plans'), html = await (await import('node:fs/promises')).readFile('public/landing.html', 'utf8');
    for (const p of Object.values(PLANS)) { const card = html.split(`data-plan="${p.id}"`)[1]?.split('</article>')[0] ?? ''; expect(card).toContain(`>$${p.price}<`); expect(card).toContain(`<b>${p.pages} pages</b>`); expect(card).toMatch(new RegExp(`<b>${p.products} products?</b>`)); expect(card).toContain(`<b>${p.queue} analyses</b> queued at once, up to ${p.day} a day`); expect(card.includes('Front of the queue')).toBe(!!p.first); }
  });
  it('продукты разделены, предел тарифа держится, чужой продукт не выбрать', async () => {
    const add = (name: string) => hit('products', 'POST', b, { name }), r = await add('Второй'), pc = ck(r, 'upvertly_product'), two = `${b}; ${pc}`, id = pc.split('=')[1]; expect(await (await hit('runs', 'GET', two)).json()).toEqual([]); expect((await (await hit('project', 'GET', two)).json()).name).toBe('Второй');
    const own = (await (await hit('runs', 'GET', b)).json())[0].id; expect((await hit('run', 'GET', two, undefined, { id: own })).status).toBe(200);
    expect((await add('Третий')).status).toBe(200); expect((await (await add('Лишний')).json()).error).toContain('3 products');
    expect((await hit('products', 'PUT', a, { id })).status).toBe(400); expect((await hit('products', 'DELETE', a, { id })).status).toBe(400); expect((await (await hit('project', 'GET', `${a}; ${pc}`)).json()).name).toBe('');
    expect((await (await hit('consent', 'GET', two)).json()).allowed).toBe(true);
    await sql("update accounts set plan='starter' where email='bob@gmail.com'"); expect((await (await hit('runs', 'POST', two, { demo: 'quiz' })).json()).error).toContain('view-only');
    expect((await hit('products', 'DELETE', b, { id })).status).toBe(200); expect((await (await hit('products', 'GET', two)).json()).items).toHaveLength(2);
  });
  it('просроченный сеанс и выход закрывают кабинет, удаление стирает всё', async () => {
    const c = ck(await byMail('ann@firm.example')); await hit('auth', 'POST', c, {}, { step: 'logout' }); expect((await hit('runs', 'GET', c)).status).toBe(401);
    expect((await hit('account', 'DELETE', a)).status).toBe(200); expect((await hit('runs', 'GET', a)).status).toBe(401); expect(await sql('select 1 from runs where id=$1', [run])).toEqual([]); expect(await sql("select 1 from accounts where email='ann@firm.example'")).toEqual([]); expect(await sql('select 1 from projects where account_id is null and id<>\'main\'')).toEqual([]);
    await sql("update account_sessions set expires_at=now()"); expect((await hit('runs', 'GET', b)).status).toBe(401);
  });
  it('команда видит клиента только с согласия, владелец попадает в основной кабинет', async () => {
    const auth = await import('../src/server/auth'), admin = await import('../src/server/admin'), log = vi.spyOn(console, 'log').mockImplementation(() => {}); await auth.status(undefined); const code = String(log.mock.calls.at(-1)![0]).slice(-8); log.mockRestore();
    const t = await auth.setup({ login: 'boss', name: 'Б', password: 'длинный пароль 1', code }), adm = `iianaliz_admin=${t}`; expect((await hit('runs', 'GET', adm)).status).toBe(401); await sql('update members set totp_on=true'); expect(await (await hit('account', 'GET', adm)).json()).toEqual({ email: null, hosted: true });
    const [{ project_id: p }] = await sql<{ project_id: string }>("select p.id as project_id from projects p join accounts a on a.id=p.account_id where email='bob@gmail.com' order by p.created_at limit 1"), seen = async () => (await admin.view('runs', t, new URLSearchParams()) as { title: string | null }[])[0].title; expect(await seen()).not.toBeNull(); await (await import('../src/server/training')).setConsent(false, p); expect(await seen()).toBeNull();
  });
  it('вход выключен, пока нет ключей', async () => { delete process.env.GOOGLE_CLIENT_ID; delete process.env.GITHUB_CLIENT_ID; delete process.env.MAIL_FROM; expect(await (await hit('auth', 'GET', '', undefined, { step: 'options' })).json()).toEqual({ google: false, github: false, email: false }); expect((await hit('auth', 'GET', '', undefined, { step: 'google' })).status).toBe(404); expect(acc.google()).toBe(false); });
});
