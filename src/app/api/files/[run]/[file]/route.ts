import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { maySee } from '@/server/accounts';
import { SHOTS } from '@/server/runs';
import { fail } from '@/server/http';

export async function GET(req: Request, c: { params: Promise<{ run: string; file: string }> }) {
  const { run, file } = await c.params;
  if (!/^[a-f0-9]{16}$/.test(run) || !/^[a-z0-9-]+\.webp$/.test(file)) return fail('Screenshot not found', 404);
  if (!await maySee(req, run)) return fail('Screenshot not found', 404);
  try { return new Response(new Uint8Array(await readFile(path.join(SHOTS, run, file))), { headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' } }); }
  catch { return fail('Screenshot not found', 404); }
}
