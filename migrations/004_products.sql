-- У клиента несколько продуктов. Продукт без клиента принадлежит владельцу платформы.
alter table projects add column account_id int references accounts(id) on delete cascade;
alter table projects add column created_at timestamptz not null default now();
update projects p set account_id = a.id, created_at = a.created_at from accounts a where a.project_id = p.id;
alter table accounts drop column project_id;
alter table accounts add column plan text not null default 'free' check (plan in ('free','starter','pro','elite'));
create index projects_account on projects (account_id, created_at);
-- Расход страниц считается на клиента: удаление анализа или продукта его не возвращает.
drop table starts;
create table starts (
  account_id int not null references accounts(id) on delete cascade,
  run_id text not null,
  pages int not null,
  at timestamptz not null default now()
);
create index starts_recent on starts (account_id, at);
-- Подключённая аналитика. Ключ зашифрован, ключ шифрования лежит вне базы.
create table connections (
  project_id text primary key references projects(id) on delete cascade,
  service text not null check (service in ('posthog','ga4','plausible')),
  settings jsonb not null,
  secret text not null,
  error text,
  ok_at timestamptz not null default now()
);
