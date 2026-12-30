import { NextResponse, type NextRequest } from 'next/server';

// Входа по паролю пока нет, поэтому сервер отвечает только своему адресу и принимает изменения только со своих страниц.
const HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.APP_HOST ? process.env.APP_HOST.split(',').map(s => s.trim()) : [])]);
const no = (error: string) => NextResponse.json({ error }, { status: 403 });

export function proxy(req: NextRequest) {
  const host = req.headers.get('host') ?? '';
  if (!HOSTS.has(host.replace(/:\d+$/, ''))) return no('Этот адрес не разрешён. Добавьте его в APP_HOST');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const o = req.headers.get('origin'); let same = false; try { same = !!o && new URL(o).host === host; } catch {}
    if (!same) return no('Запрос пришёл с другого сайта');
    if (req.method !== 'DELETE' && !req.headers.get('content-type')?.startsWith('application/json')) return no('Нужен JSON');
  }
  return NextResponse.next();
}
export const config = { matcher: ['/((?!_next/).*)'] };
