import { createDemo, createRun, listRuns } from '@/server/runs';
import { RunIn, handle, json } from '@/server/http';

export const GET = () => handle(async () => json(await listRuns()));
export const POST = (req: Request) => handle(async () => { const b = RunIn.parse(await req.json()); return json({ id: 'demo' in b ? await createDemo(b.demo) : await createRun(b) }, 201); });
