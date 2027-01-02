import { sql } from './db';
import { note } from './journal';

/** Просим отзыв один раз: после двух своих готовых анализов, когда ничего не считается. Примеры и неудачные анализы не в счёт. */
export async function shouldAsk(account: number | null): Promise<boolean> {
  if (account === null) return false;
  const [r] = await sql<{ ask: boolean }>(`select a.feedback_at is null and (select count(*) from starts where account_id=a.id and own and pages > 0) >= 2
    and not exists (select 1 from runs where project_id in (select id from projects where account_id=a.id) and state in ('queued','running')) as ask from accounts a where a.id=$1`, [account]); return !!r?.ask;
}
export const skip = (account: number) => sql('update accounts set feedback_at=now() where id=$1 and feedback_at is null', [account]);
export async function leaveFeedback(account: number, want: string, improve: string) {
  await sql('insert into feedback(account_id,want,improve) values ($1,$2,$3)', [account, want, improve]); await skip(account); await note(null, 'Новый отзыв', `№${account}`);
}
