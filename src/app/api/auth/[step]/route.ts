import { z } from 'zod';
import * as a from '@/server/accounts';
import { reportSignup, signupId } from '@/server/ads';
import { fail, handle, json } from '@/server/http';
import { UserError } from '@/engine/safety';

type C = { params: Promise<{ step: string }> };
const go = (to: string, ...cookies: string[]) => { const h = new Headers({ location: to, 'cache-control': 'no-store' }); cookies.forEach(c => h.append('set-cookie', c)); return new Response(null, { status: 303, headers: h }); };
/** Новый кабинет: один номер регистрации для пикселя в браузере и для отправки с сервера. */
const joined = (req: Request) => { const id = signupId(); void reportSignup(req, id); return a.newcomer(req, id); };
const inside = (req: Request, token: string) => a.setCookie(req, a.SESSION, token, a.DAYS * 86_400);

export const GET = (req: Request, c: C) => handle(async () => {
  const { step } = await c.params, q = new URL(req.url).searchParams, open = a.hosted();
  if (step === 'options') return json({ google: open && a.google(), github: open && a.github(), email: open && a.mail() });
  if (step === 'google' && open && a.google()) { const g = a.googleStart(req, a.pageOf(q.get('url'))); return go(g.url, a.setCookie(req, a.OAUTH, g.keep, 600)); }
  if (step === 'github' && open && a.github()) { const g = a.githubStart(req, a.pageOf(q.get('url'))); return go(g.url, a.setCookie(req, a.OAUTH, g.keep, 600)); }
  const back = !open ? null : step === 'callback' && a.google() ? a.googleBack : step === 'github-callback' && a.github() ? a.githubBack : null;
  if (back) {
    const drop = a.setCookie(req, a.OAUTH, '', 0);
    try { const r = await back(req, q); return go(a.origin(req) + a.resumeTo(req, r.to), drop, a.setCookie(req, a.NEXT, '', 0), inside(req, r.token), ...(r.fresh ? [joined(req)] : [])); }
    catch (e) { if (!(e instanceof UserError)) console.error(e); return go(`${a.origin(req)}/login?error=${encodeURIComponent(e instanceof UserError ? e.message : 'Something went wrong. Please try again.')}`, drop); }
  }
  return fail('Not found', 404);
});
export const POST = (req: Request, c: C) => handle(async () => {
  const { step } = await c.params; if (!a.hosted()) return fail('Not found', 404);
  if (step === 'email') { const p = z.object({ email: z.string().trim().max(200).pipe(z.email()), url: z.string().max(2000).default('') }).safeParse(await req.json()); if (!p.success) return fail('Please check the email address.'); await a.sendLink(req, p.data.email, a.pageOf(p.data.url)); return json({ ok: true }); }
  if (step === 'verify') { const { token } = z.object({ token: z.string().max(100) }).parse(await req.json()), r = await a.useLink(token), res = json({ to: a.resumeTo(req, r.to) }); res.headers.append('set-cookie', a.setCookie(req, a.NEXT, '', 0)); res.headers.append('set-cookie', inside(req, r.token)); if (r.fresh) res.headers.append('set-cookie', joined(req)); return res; }
  if (step === 'logout') { await a.leave(req); const res = json({ ok: true }); res.headers.set('set-cookie', a.setCookie(req, a.SESSION, '', 0)); return res; }
  return fail('Not found', 404);
});
