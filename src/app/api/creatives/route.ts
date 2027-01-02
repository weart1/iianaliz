import { workspace } from '@/server/accounts';
import { createCreative } from '@/server/creatives';
import { handle, json } from '@/server/http';

export const POST = (req: Request) => handle(async () => json({ id: await createCreative(req, await workspace(req)) }, 201));
