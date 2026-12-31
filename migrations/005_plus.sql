-- Старший тариф теперь называется Plus.
alter table accounts drop constraint accounts_plan_check;
update accounts set plan = 'plus' where plan = 'elite';
alter table accounts add constraint accounts_plan_check check (plan in ('free','starter','pro','plus'));
