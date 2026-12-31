import { holder } from '@/server/accounts';
import { decide, getRun, removeRun, retryRun } from '@/server/runs';
import { ActionIn, fail, handle, json } from '@/server/http';

type C = { params: Promise<{ id: string }> };
const none = () => fail('Analysis not found', 404);
export const GET = (req: Request, c: C) => handle(async () => { const r = await getRun((await c.params).id, await holder(req, (await c.params).id)); return r ? json(r) : none(); });
export const POST = (req: Request, c: C) => handle(async () => {
  const { id } = await c.params, p = await holder(req, id), b = ActionIn.parse(await req.json());
  if (b.action === 'retry') { const next = await retryRun(id, p); return next ? json({ id: next }) : none(); }
  return await decide(id, b.finding, b.status, b.reason, p) ? json({ ok: true }) : none();
});
export const DELETE = (req: Request, c: C) => handle(async () => await removeRun((await c.params).id, await holder(req, (await c.params).id)) ? json({ ok: true }) : none());
