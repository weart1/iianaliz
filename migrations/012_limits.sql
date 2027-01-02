-- Расход на Claude считаем по клиентам: у каждого тарифа свой предел.
alter table usage add column account_id int references accounts(id) on delete set null;
create index usage_account on usage (account_id, at) where account_id is not null;
-- Учебные примеры в дневной предел тарифа не входят.
alter table starts add column own boolean not null default true;
update starts set own = false where pages = 0;
