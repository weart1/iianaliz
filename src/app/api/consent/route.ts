import { z } from 'zod';
import { consents } from '@/server/admin';
import { handle, json } from '@/server/http';
import { setConsent } from '@/server/training';

export const GET = () => handle(async () => json(await consents()));
export const PUT = (req: Request) => handle(async () => { await setConsent(z.object({ allowed: z.boolean() }).parse(await req.json()).allowed); return json(await consents()); });
