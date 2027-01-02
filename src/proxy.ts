import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse, type NextRequest } from 'next/server';

// Сервер отвечает только своему адресу и принимает изменения только со своих страниц.
const HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.APP_HOST ? process.env.APP_HOST.split(',').map(s => s.trim()) : [])]);
const OPEN = /^\/(api|admin|landing|fonts|demo)(\/|$)|^\/[^/]+\.[a-z0-9]+$/;
const no = (error: string) => NextResponse.json({ error }, { status: 403 });

/** Готовая страница по текущему адресу. Переадресация внутри Next.js за nginx с HTTPS ломается, поэтому отдаём файл сами. */
const page = async (file: string) => new NextResponse(await readFile(path.join(process.cwd(), 'public', file), 'utf8'), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

export async function proxy(req: NextRequest) {
  const host = req.headers.get('host') ?? '';
  if (!HOSTS.has(host.replace(/:\d+$/, ''))) return no('This address is not allowed. Add it to APP_HOST');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const o = req.headers.get('origin'); let same = false; try { same = !!o && new URL(o).host === host; } catch {}
    if (!same) return no('The request came from another site');
    // Файлы принимает только загрузка креатива. Источник запроса уже проверен строкой выше.
    const type = req.headers.get('content-type') ?? '', file = req.nextUrl.pathname === '/api/creatives' && type.startsWith('multipart/form-data');
    if (req.method !== 'DELETE' && !file && !type.startsWith('application/json')) return no('JSON is required');
  }
  const p = req.nextUrl.pathname; if (p === '/login') return page('login.html');
  // На открытом адресе без входа видны только главная и вход. Настоящая проверка сеанса идёт в каждом запросе к данным.
  if (process.env.APP_HOST && !OPEN.test(p) && !req.cookies.has('upvertly_session') && !req.cookies.has('iianaliz_admin')) return p === '/' ? page('landing.html') : NextResponse.redirect(`https://${host}/login`);
  return NextResponse.next();
}
export const config = { matcher: ['/((?!_next/).*)'] };
