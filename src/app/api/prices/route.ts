import { prices } from '@/server/billing';
import { handle, json } from '@/server/http';

/** Цены для главной. Видны всем, как и сама главная. */
export const dynamic = 'force-dynamic';
export const GET = () => handle(async () => json(await prices()));
