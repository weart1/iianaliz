import { z } from 'zod';
import { origin, owner } from '@/server/accounts';
import { marksOf } from '@/server/ads';
import { billing, buy, portal } from '@/server/billing';
import { handle, json } from '@/server/http';

const who = async (req: Request) => (await owner(req))?.id ?? null;
export const GET = (req: Request) => handle(async () => json(await billing(await who(req))));
export const POST = (req: Request) => handle(async () => {
  const a = await who(req), b = z.union([z.object({ plan: z.enum(['starter', 'pro', 'elite']) }), z.object({ manage: z.literal(true) })]).parse(await req.json());
  return json('plan' in b ? await buy(a, b.plan, origin(req), marksOf(req)) : await portal(a, origin(req)));
});
