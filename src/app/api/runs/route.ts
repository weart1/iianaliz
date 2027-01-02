import { workspace } from '@/server/accounts';
import { demoCreative, demoPath } from '@/server/creatives';
import { createDemo, createRun, listRuns } from '@/server/runs';
import { RunIn, handle, json } from '@/server/http';

export const GET = (req: Request) => handle(async () => json(await listRuns(await workspace(req))));
export const POST = (req: Request) => handle(async () => { const p = await workspace(req), b = RunIn.parse(await req.json()); return json({ id: 'demo' in b ? b.demo === 'creative' ? await demoCreative(p) : b.demo === 'path' ? await demoPath(p) : await createDemo(b.demo, p) : await createRun(b, false, p) }, 201); });
