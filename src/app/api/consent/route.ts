import { z } from 'zod';
import { owner, workspace } from '@/server/accounts';
import { consents } from '@/server/admin';
import { handle, json } from '@/server/http';
import { idsOf } from '@/server/products';
import { setConsent } from '@/server/training';

export const GET = (req: Request) => handle(async () => json(await consents(await workspace(req))));
export const PUT = (req: Request) => handle(async () => { const p = await workspace(req), { allowed } = z.object({ allowed: z.boolean() }).parse(await req.json()); for (const id of await idsOf((await owner(req))?.id ?? null)) await setConsent(allowed, id); return json(await consents(p)); });
