import { ROLES, type Role } from '../admin/shared';
import { sql } from './db';

/** Журнал только пополняется: изменить или удалить запись не даёт сама база. */
export const note = (who: { name: string; role: Role } | null, action: string, detail = '') => sql('insert into journal(who,role,action,detail) values ($1,$2,$3,$4)', [who?.name ?? 'Клиент', who ? ROLES[who.role][0] : 'Кабинет', action, detail.slice(0, 500)]);
