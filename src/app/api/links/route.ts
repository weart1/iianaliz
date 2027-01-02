import { z } from 'zod';
import { fail, handle, json } from '@/server/http';
import { links, unlink } from '@/server/links';

export const GET = (req: Request) => handle(async () => json(await links(req)));
export const DELETE = (req: Request) => handle(async () => await unlink(req, z.object({ id: z.number().int() }).parse(await req.json()).id) ? json({ ok: true }) : fail('Connection not found', 404));
