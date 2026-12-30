import { getProfile, saveProfile } from '@/server/runs';
import { ProfileIn, handle, json } from '@/server/http';

export const GET = () => handle(async () => json(await getProfile()));
export const PUT = (req: Request) => handle(async () => json(await saveProfile(ProfileIn.parse(await req.json()))));
