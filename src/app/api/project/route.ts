import { workspace } from '@/server/accounts';
import { getProfile, saveProfile } from '@/server/runs';
import { ProfileIn, handle, json } from '@/server/http';

export const GET = (req: Request) => handle(async () => json(await getProfile(await workspace(req))));
export const PUT = (req: Request) => handle(async () => { const p = await workspace(req); return json(await saveProfile(ProfileIn.parse(await req.json()), p)); });
