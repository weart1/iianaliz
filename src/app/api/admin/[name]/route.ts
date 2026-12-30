import type { NextRequest } from 'next/server';
import { action, view } from '@/server/admin';
import { COOKIE } from '@/server/auth';
import { fail, handle, json } from '@/server/http';

type C = { params: Promise<{ name: string }> };
export const GET = (req: NextRequest, c: C) => handle(async () => { const d = await view((await c.params).name, req.cookies.get(COOKIE)?.value, req.nextUrl.searchParams); return d === null ? fail('Такого раздела нет', 404) : json(d); });
export const POST = (req: NextRequest, c: C) => handle(async () => {
  const r = await action((await c.params).name, req.cookies.get(COOKIE)?.value, await req.json()); if (!r) return fail('Такого действия нет', 404);
  const res = json(r.data ?? { ok: true }); if (r.token === undefined) return res;
  const secure = (req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol).startsWith('https');
  res.headers.set('set-cookie', `${COOKIE}=${r.token ?? ''}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${r.token ? 8 * 3600 : 0}${secure ? '; Secure' : ''}`); return res;
});
