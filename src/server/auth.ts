import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { renderSVG } from 'uqr';
import { ROLES, can, type Me, type Perm, type Role, type Views } from '../admin/shared';
import { UserError } from '../engine/safety';
import { sql } from './db';
import { note } from './journal';

/** Нет входа или нет прав. */
export class Denied extends Error { constructor(message: string, public status: 401 | 403) { super(message); } }
export const COOKIE = 'iianaliz_admin';
const HOURS = 8, FAILS = 5, LOCK_MIN = 15, WRONG = `Неверное имя, пароль или код. После ${FAILS} ошибок вход закрывается на ${LOCK_MIN} минут`;
const hosted = () => !!process.env.APP_HOST, g = globalThis as { __setup?: string };

const derive = (p: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(p.normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 128 << 20 }, (e, k) => e ? no(e) : ok(k)));
export async function hash(p: string) { const salt = randomBytes(16); return `${salt.toString('base64')}.${(await derive(p, salt)).toString('base64')}`; }
async function matches(p: string, stored: string) { const [salt, key] = stored.split('.').map(s => Buffer.from(s, 'base64')); return timingSafeEqual(await derive(p, salt), key); }
const NOBODY = `${Buffer.alloc(16).toString('base64')}.${Buffer.alloc(32, 1).toString('base64')}`;

// Одноразовые коды по RFC 6238: 6 цифр, шаг 30 секунд.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32 = (b: Buffer) => { let bits = '', out = ''; for (const x of b) bits += x.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += ABC[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
const un32 = (s: string) => { let bits = ''; for (const c of s) bits += ABC.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from((bits.match(/.{8}/g) ?? []).map(x => parseInt(x, 2))); };
export function codeAt(secret: string, step: number) { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(step)); const h = createHmac('sha1', un32(secret)).update(m).digest(), o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0'); }
export const stepNow = () => Math.floor(Date.now() / 30_000);
const okStep = (secret: string, code: string, after: number) => { const c = code.replace(/\s/g, ''); return /^\d{6}$/.test(c) ? [0, -1, 1].map(d => stepNow() + d).find(s => s > after && timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(c))) : undefined; };

type Member = { id: number; login: string; name: string; role: Role; password: string; temporary: boolean; totp: string | null; totp_on: boolean; totp_step: number | string; active: boolean; locked_until: Date | null };
const digest = (t: string) => createHash('sha256').update(t).digest('hex');
const toMe = (m: Member): Me => ({ id: m.id, login: m.login, name: m.name, role: m.role, totp: m.totp_on, need: m.temporary ? 'password' : hosted() && !m.totp_on ? 'totp' : null });
const strong = (p: string) => { if (p.length < 10) throw new UserError('Пароль короче 10 знаков. Удобно взять несколько слов'); };
async function open(id: number) { const t = randomBytes(32).toString('base64url'); await sql('delete from sessions where expires_at < now()'); await sql(`insert into sessions(token,member_id,expires_at) values ($1,$2, now() + interval '${HOURS} hours')`, [digest(t), id]); return t; }

export async function status(token: string | undefined): Promise<Views['me']> {
  const m = token && (await sql<Member>('select m.* from sessions s join members m on m.id=s.member_id where s.token=$1 and s.expires_at > now() and m.active', [digest(token)]))[0];
  if (m) return { state: 'in', me: toMe(m) };
  if ((await sql('select 1 from members limit 1')).length) return { state: 'out' };
  if (hosted() && !g.__setup) { g.__setup = String(randomInt(1e8)).padStart(8, '0'); console.log(`Код для создания владельца админки: ${g.__setup}`); }
  return { state: 'setup', needCode: hosted() };
}
/** Проверяет вход и право. Пока человек не сменил временный пароль или не включил второй фактор, разделы закрыты. */
export async function guard(token: string | undefined, perm?: Perm, early = false): Promise<Me> {
  const { me } = await status(token); if (!me) throw new Denied('Войдите в админку', 401);
  if (me.need && !early) throw new Denied(me.need === 'password' ? 'Сначала смените временный пароль' : 'Сначала включите вход по коду', 403);
  if (perm && !can(me.role, perm)) throw new Denied('У вашей роли нет доступа к этому разделу', 403); return me;
}

export async function setup(b: { login: string; name: string; password: string; code: string }) {
  strong(b.password); if (hosted() && (!g.__setup || b.code.trim() !== g.__setup)) throw new UserError('Код не подошёл. Он напечатан в журнале сервера');
  const [m] = await sql<{ id: number }>("insert into members(login,name,role,password,temporary) select $1,$2,'owner',$3,false where not exists (select 1 from members) returning id", [b.login, b.name, await hash(b.password)]);
  if (!m) throw new UserError('Владелец уже создан. Войдите под его именем'); g.__setup = undefined; await note({ name: b.name, role: 'owner' }, 'Создан владелец админки'); return open(m.id);
}
export async function login(b: { login: string; password: string; code: string }): Promise<{ token: string } | { need: 'code' }> {
  const [m] = await sql<Member>('select * from members where login=$1 and active', [b.login]), locked = !!m?.locked_until && new Date(m.locked_until) > new Date();
  if (!await matches(b.password, m?.password ?? NOBODY) || !m || locked) { if (m && !locked) await miss(m.id); throw new UserError(WRONG); }
  if (m.totp_on) {
    if (!b.code.trim()) return { need: 'code' };
    const s = okStep(m.totp!, b.code, Number(m.totp_step)); if (s === undefined || !(await sql('update members set totp_step=$2 where id=$1 and totp_step < $2 returning id', [m.id, s])).length) { await miss(m.id); throw new UserError(WRONG); }
  }
  await sql('update members set fails=0, locked_until=null where id=$1', [m.id]); await note(m, 'Вход в админку'); return { token: await open(m.id) };
}
const miss = (id: number) => sql(`update members set fails = case when fails + 1 >= ${FAILS} then 0 else fails + 1 end, locked_until = case when fails + 1 >= ${FAILS} then now() + interval '${LOCK_MIN} minutes' else locked_until end where id=$1`, [id]);
export const logout = async (token: string | undefined) => { if (token) await sql('delete from sessions where token=$1', [digest(token)]); };

export async function changePassword(me: Me, was: string, now: string, token: string) {
  const [m] = await sql<Member>('select * from members where id=$1', [me.id]); if (!await matches(was, m.password)) { await miss(me.id); throw new UserError('Текущий пароль не подошёл'); }
  strong(now); if (was === now) throw new UserError('Новый пароль должен отличаться от прежнего');
  await sql('update members set password=$2, temporary=false where id=$1', [me.id, await hash(now)]); await sql('delete from sessions where member_id=$1 and token<>$2', [me.id, digest(token)]); await note(me, 'Сменён пароль');
}
export async function totpStart(me: Me) {
  if (me.totp) throw new UserError('Вход по коду уже включён'); const secret = b32(randomBytes(20)); await sql('update members set totp=$2 where id=$1 and not totp_on', [me.id, secret]);
  return { secret: secret.match(/.{4}/g)!.join(' '), svg: renderSVG(`otpauth://totp/${encodeURIComponent(`iianaliz:${me.login}`)}?secret=${secret}&issuer=iianaliz`, { border: 2 }) };
}
export async function totpOn(me: Me, code: string) {
  const [m] = await sql<Member>('select * from members where id=$1', [me.id]), s = m.totp ? okStep(m.totp, code, 0) : undefined; if (s === undefined) throw new UserError('Код не подошёл. Проверьте время на телефоне');
  await sql('update members set totp_on=true, totp_step=$2 where id=$1', [me.id, s]); await note(me, 'Включён вход по коду');
}
export async function totpOff(me: Me, password: string) {
  if (hosted()) throw new UserError('На открытом адресе вход по коду обязателен');
  const [m] = await sql<Member>('select * from members where id=$1', [me.id]); if (!await matches(password, m.password)) { await miss(me.id); throw new UserError('Пароль не подошёл'); }
  await sql('update members set totp_on=false, totp=null where id=$1', [me.id]); await note(me, 'Выключен вход по коду');
}

const temp = () => Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('')).join('-');
export async function addMember(me: Me, b: { login: string; name: string; role: Role }) {
  const password = temp(), r = await sql('insert into members(login,name,role,password) values ($1,$2,$3,$4) on conflict (login) do nothing returning id', [b.login, b.name, b.role, await hash(password)]);
  if (!r.length) throw new UserError('Такое имя для входа уже занято'); await note(me, 'Добавлен участник', `${b.name}, ${ROLES[b.role][0]}`); return { password };
}
export async function setMember(me: Me, id: number, b: { role: Role; active: boolean }) {
  if (id === me.id) throw new UserError('Свою роль поменять нельзя: можно остаться без владельца'); const [m] = await sql<Member>('update members set role=$2, active=$3 where id=$1 returning *', [id, b.role, b.active]); if (!m) throw new UserError('Участник не найден');
  await sql('delete from sessions where member_id=$1', [id]); await note(me, b.active ? 'Изменён доступ' : 'Закрыт доступ', `${m.name}, ${ROLES[b.role][0]}`);
}
export async function resetMember(me: Pick<Me, 'name' | 'role'>, id: number) {
  const password = temp(), [m] = await sql<Member>('update members set password=$2, temporary=true, totp=null, totp_on=false, fails=0, locked_until=null where id=$1 returning *', [id, await hash(password)]); if (!m) throw new UserError('Участник не найден');
  await sql('delete from sessions where member_id=$1', [id]); await note(me, 'Сброшен пароль', m.name); return { password };
}
