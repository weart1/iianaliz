import { z } from 'zod';
import { workspace } from '@/server/accounts';
import { connect, connection, disconnect, topPages } from '@/server/analytics';
import { handle, json } from '@/server/http';
import { trackIn } from '@/server/track';

// Номера и имя сайта попадают в адрес запроса, поэтому лишние символы не пропускаем.
const secret = z.string().trim().min(10).max(6000), digits = z.string().trim().regex(/^\d{1,20}$/);
const In = z.discriminatedUnion('service', [
  z.object({ service: z.literal('posthog'), secret, settings: z.object({ region: z.enum(['us', 'eu']), project: digits }) }),
  z.object({ service: z.literal('ga4'), secret, settings: z.object({ property: digits }) }),
  z.object({ service: z.literal('plausible'), secret, settings: z.object({ site: z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z0-9-]+$/).max(200) }) })
]);
export const GET = (req: Request) => handle(async () => { const p = await workspace(req); return json(new URL(req.url).searchParams.has('pages') ? await topPages(p) : await connection(p)); });
export const PUT = (req: Request) => handle(async () => { const p = await workspace(req), b = In.parse(await req.json()); await connect(p, b.service, b.settings, b.secret); void trackIn(p, 'analytics_connected', { service: b.service }); return json(await connection(p)); });
export const DELETE = (req: Request) => handle(async () => { await disconnect(await workspace(req)); return json(null); });
