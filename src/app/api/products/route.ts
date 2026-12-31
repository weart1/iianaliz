import { z } from 'zod';
import { UserError } from '@/engine/safety';
import { DAYS, PRODUCT, owner, setCookie, workspace } from '@/server/accounts';
import { handle, json } from '@/server/http';
import { addProduct, cabinet, idsOf, removeProduct } from '@/server/products';

const pick = (req: Request, id: string) => { const r = json({ id }); r.headers.set('set-cookie', setCookie(req, PRODUCT, id, DAYS * 86_400)); return r; };
const who = async (req: Request) => (await owner(req))?.id ?? null, One = z.object({ id: z.string().max(40) });
export const GET = (req: Request) => handle(async () => json(await cabinet(await who(req), await workspace(req))));
export const POST = (req: Request) => handle(async () => { const a = await who(req); await workspace(req); return pick(req, await addProduct(a, z.object({ name: z.string().trim().min(1).max(120) }).parse(await req.json()).name)); });
export const PUT = (req: Request) => handle(async () => { const a = await who(req), { id } = One.parse(await req.json()); if (!(await idsOf(a)).includes(id)) throw new UserError('Product not found'); return pick(req, id); });
export const DELETE = (req: Request) => handle(async () => { const a = await who(req), { id } = One.parse(await req.json()); await removeProduct(a, id); return json({ ok: true }); });
