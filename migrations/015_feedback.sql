-- Отзывы клиентов. feedback_at: когда человек ответил или закрыл окно, второй раз не спрашиваем.
alter table accounts add column feedback_at timestamptz;
create table feedback (
  id int generated always as identity primary key,
  account_id int not null references accounts(id) on delete cascade,
  want text not null, improve text not null,
  created_at timestamptz not null default now()
);
