// Новый временный пароль, если владелец забыл свой. Сначала остановите сервер, потом: npm run password -- имя
import { resetMember } from '../src/server/auth';
import { sql } from '../src/server/db';

async function main() {
  const login = (process.argv[2] ?? '').toLowerCase(), all = await sql<{ id: number; login: string }>('select id, login from members where active order by id'), m = all.find(x => x.login === login);
  if (!m) { console.log(all.length ? `Укажите имя для входа. Есть: ${all.map(x => x.login).join(', ')}` : 'В админке ещё никого нет. Откройте /admin и создайте владельца'); process.exit(1); }
  console.log(`Временный пароль для ${m.login}: ${(await resetMember({ name: 'Командная строка', role: 'owner' }, m.id)).password}`); process.exit(0);
}
main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
