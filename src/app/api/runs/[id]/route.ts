import { decide, getRun, removeRun, retryRun } from '@/server/runs';
import { ActionIn, fail, handle, json } from '@/server/http';

type C = { params: Promise<{ id: string }> };
const none = () => fail('Разбор не найден', 404);
export const GET = (_: Request, c: C) => handle(async () => { const r = await getRun((await c.params).id); return r ? json(r) : none(); });
export const POST = (req: Request, c: C) => handle(async () => {
  const { id } = await c.params, b = ActionIn.parse(await req.json());
  if (b.action === 'retry') { const next = await retryRun(id); return next ? json({ id: next }) : none(); }
  return await decide(id, b.finding, b.status, b.reason) ? json({ ok: true }) : none();
});
export const DELETE = (_: Request, c: C) => handle(async () => await removeRun((await c.params).id) ? json({ ok: true }) : none());
