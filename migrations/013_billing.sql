-- Оплата через Stripe. paid_plan это тариф, за который клиент платит; plan может отличаться, если его поменял владелец.
alter table accounts add column stripe_customer text unique;
alter table accounts add column stripe_sub text;
alter table accounts add column paid_plan text;
alter table accounts add column paid_status text;
alter table accounts add column paid_until timestamptz;
alter table accounts add column paid_ends boolean not null default false;
create table stripe_hooks (id text primary key, secret text not null, at timestamptz not null default now());
