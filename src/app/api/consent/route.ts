import { z } from 'zod';
import { workspace } from '@/server/accounts';
import { consents } from '@/server/admin';
import { handle, json } from '@/server/http';
import { setConsent } from '@/server/training';

export const GET = (req: Request) => handle(async () => json(await consents(await workspace(req))));
export const PUT = (req: Request) => handle(async () => { const p = await workspace(req); await setConsent(z.object({ allowed: z.boolean() }).parse(await req.json()).allowed, p); return json(await consents(p)); });
