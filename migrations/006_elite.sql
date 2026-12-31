-- Старший тариф снова называется Elite.
alter table accounts drop constraint accounts_plan_check;
update accounts set plan = 'elite' where plan = 'plus';
alter table accounts add constraint accounts_plan_check check (plan in ('free','starter','pro','elite'));
