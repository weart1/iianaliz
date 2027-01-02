import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// Адрес вводит пользователь, поэтому браузер сервера не должен попасть во внутреннюю сеть.
const closed = new BlockList();
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) closed.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16]] as const) closed.addSubnet(ip, bits, 'ipv6');

export const DEMO_HOST = 'demo.iianaliz.local';
const proxied = () => !!(process.env.HTTPS_PROXY || process.env.https_proxy);
export function openIp(ip: string) {
  const v4 = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1] ?? ip, kind = isIP(v4);
  if (v4.toLowerCase().startsWith('::ffff:')) return false;
  return kind > 0 && !closed.check(v4, kind === 4 ? 'ipv4' : 'ipv6');
}

export class UserError extends Error {}
/** Бесплатные страницы кончились: браузер сам откроет оплату. */
export class NeedPlan extends UserError {}

/** Приводит ввод к обычному адресу или объясняет, что не так. */
export function parseUrl(raw: string): URL {
  let u: URL; const s = raw.trim();
  try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[^/]+:\d+(\/|$)/.test(s) ? s : `https://${s}`); } catch { throw new UserError('Check the link. Example: https://example.com/page'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new UserError('The link must start with https://');
  if (u.username || u.password) throw new UserError('Remove the username and password from the link');
  if (u.port) throw new UserError('Links with a port number are not supported');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) ? !openIp(host) : !host.includes('.') || /(^|\.)(localhost|local|internal|lan|home|corp)$/i.test(host)) { if (host !== DEMO_HOST) throw new UserError('This page is not available from the internet'); }
  return u;
}

const seen = new Map<string, { ok: boolean; at: number }>();
export async function allowed(url: string): Promise<boolean> {
  if (/^(data|blob|about):/.test(url)) return true;
  let u: URL; try { u = parseUrl(url); } catch { return false; }
  const host = u.hostname.replace(/^\[|\]$/g, ''); if (isIP(host)) return openIp(host);
  const hit = seen.get(host); if (hit && Date.now() - hit.at < 60_000) return hit.ok;
  let ok: boolean;
  try { const all = await lookup(host, { all: true }); ok = all.length > 0 && all.every(a => openIp(a.address)); }
  catch { ok = proxied(); } // За прокси имена разрешает он сам и сам применяет свои ограничения.
  if (seen.size > 5000) seen.clear(); seen.set(host, { ok, at: Date.now() }); return ok;
}
