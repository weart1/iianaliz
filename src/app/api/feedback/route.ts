import { z } from 'zod';
import { owner } from '@/server/accounts';
import { leaveFeedback, shouldAsk, skip } from '@/server/feedback';
import { fail, handle, json } from '@/server/http';

const text = z.string().trim().max(2000);
export const GET = (req: Request) => handle(async () => json({ ask: await shouldAsk((await owner(req))?.id ?? null) }));
export const POST = (req: Request) => handle(async () => {
  const a = await owner(req), b = z.union([z.object({ skip: z.literal(true) }), z.object({ want: text, improve: text })]).parse(await req.json()); if (!a) return json({ ok: true });
  if ('skip' in b) await skip(a.id); else { if (!b.want && !b.improve) return fail('Write at least a few words'); await leaveFeedback(a.id, b.want, b.improve); } return json({ ok: true });
});
