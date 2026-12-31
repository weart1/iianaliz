import { SESSION, removeAccount, setCookie, whoami } from '@/server/accounts';
import { handle, json } from '@/server/http';

export const GET = (req: Request) => handle(async () => json(await whoami(req)));
export const DELETE = (req: Request) => handle(async () => { await removeAccount(req); const res = json({ ok: true }); res.headers.set('set-cookie', setCookie(req, SESSION, '', 0)); return res; });
