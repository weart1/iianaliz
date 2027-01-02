import { lookup } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { UserError, openIp, parseUrl } from '../engine/safety';

/** Скачивает картинку по ссылке. Адрес проверяется в момент соединения, поэтому подменить его после проверки нельзя. */
export async function grab(raw: string, max = 4_500_000, reach = { parse: parseUrl, ok: openIp }): Promise<Buffer> {
  let u = reach.parse(raw);
  for (let hop = 0; hop < 4; hop++) {
    const r = await new Promise<Buffer | string>((ok, no) => {
      const fail = (m = 'We could not download this picture. Check that the link opens without signing in') => no(new UserError(m));
      const req = (u.protocol === 'http:' ? http : https).get(u, { timeout: 15_000, headers: { accept: 'image/*' }, lookup: (h, o, cb) => lookup(h, { ...o, all: true }, (e, all) => { if (e || !all.length || !all.every(a => reach.ok(a.address))) return cb(e ?? new Error('closed'), '', 4); o.all ? cb(null, all) : cb(null, all[0].address, all[0].family); }) }, res => {
        const to = res.headers.location; if (res.statusCode! >= 300 && res.statusCode! < 400 && to) { res.destroy(); return ok(to); }
        if (res.statusCode !== 200) { res.destroy(); return fail(); } const parts: Buffer[] = []; let n = 0;
        res.on('data', (b: Buffer) => { n += b.length; if (n > max) { res.destroy(); fail('The picture is too large'); } else parts.push(b); }); res.on('end', () => ok(Buffer.concat(parts))); res.on('error', () => fail());
      });
      const late = setTimeout(() => req.destroy(new Error('late')), 30_000); req.on('close', () => clearTimeout(late)); req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', () => fail());
    });
    if (typeof r !== 'string') return r; u = reach.parse(new URL(r, u).href);
  }
  throw new UserError('This link redirects too many times');
}
