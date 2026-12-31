-- Клиенты: у каждого свой кабинет (project). Удаление кабинета удаляет и вход, и анализы.
create table accounts (
  id int generated always as identity primary key,
  email text not null unique check (email = lower(email)),
  google_sub text unique,
  name text not null default '',
  project_id text not null unique references projects(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
-- Храним только отпечатки: по базе нельзя войти под чужим именем.
create table account_sessions (
  token text primary key,
  account_id int not null references accounts(id) on delete cascade,
  expires_at timestamptz not null
);
create table login_links (
  token text primary key,
  email text not null,
  page text not null default '',
  ip text not null,
  used boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index login_links_recent on login_links (created_at);
-- Запуски анализов для дневного предела. Повторный запуск тоже считается.
create table starts (
  project_id text not null references projects(id) on delete cascade,
  at timestamptz not null default now()
);
create index starts_recent on starts (project_id, at);
