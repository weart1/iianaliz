-- Админка: люди, сеансы, журнал и согласия.
create table members (
  id int generated always as identity primary key,
  login text not null unique,
  name text not null,
  role text not null check (role in ('owner','admin','expert','engineer','support')),
  password text not null,
  -- Временный пароль человек меняет при первом входе.
  temporary boolean not null default true,
  totp text,
  totp_on boolean not null default false,
  -- Номер последнего принятого кода: один код нельзя использовать дважды.
  totp_step bigint not null default 0,
  active boolean not null default true,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create table sessions (
  token text primary key,
  member_id int not null references members(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table journal (
  id int generated always as identity primary key,
  at timestamptz not null default now(),
  who text not null,
  role text not null,
  action text not null,
  detail text not null default ''
);
insert into projects(id, profile) values ('main', '{}') on conflict do nothing;
create table consents (
  id int generated always as identity primary key,
  project_id text not null references projects(id) on delete cascade,
  allowed boolean not null,
  at timestamptz not null default now()
);
create function no_change() returns trigger language plpgsql as $$ begin raise exception 'Запись в % нельзя изменить или удалить', tg_table_name; end $$;
create trigger journal_fixed before update or delete on journal for each row execute function no_change();
create trigger consents_fixed before update on consents for each row execute function no_change();

-- Версии ИИ. Настройки версии после создания не меняются: другие настройки это другая версия.
create table sets (
  id int generated always as identity primary key,
  total int not null default 0,
  sites int not null default 0,
  frozen boolean not null default false,
  author text not null,
  created_at timestamptz not null default now()
);
create table versions (
  n int primary key,
  parent int references versions(n),
  set_id int references sets(id),
  config jsonb not null,
  changes jsonb not null default '[]',
  note text not null default '',
  state text not null default 'draft' check (state in ('draft','trial','live','old','rejected')),
  author text not null,
  created_at timestamptz not null default now(),
  trial_at timestamptz,
  live_at timestamptz
);
create unique index versions_live on versions (state) where state = 'live';
create unique index versions_trial on versions (state) where state = 'trial';
create function version_fixed() returns trigger language plpgsql as $$ begin
  if new.config is distinct from old.config or new.parent is distinct from old.parent or new.set_id is distinct from old.set_id then raise exception 'Настройки версии нельзя менять, соберите новую'; end if; return new;
end $$;
create trigger versions_fixed before update on versions for each row execute function version_fixed();
insert into versions(n, config, note, state, author, live_at) values (1, '{"tune":{},"instructions":"","samples":[]}', 'Исходные проверки', 'live', 'Система', now());
create table approvals (
  id int generated always as identity primary key,
  version int not null references versions(n),
  member_id int not null references members(id),
  at timestamptz not null default now()
);
create table exams (
  id int generated always as identity primary key,
  version int not null references versions(n),
  base int not null references versions(n),
  tasks int not null,
  result jsonb not null,
  at timestamptz not null default now()
);

-- Материал для дообучения.
alter table runs add column version int references versions(n);
create table scans (
  run_id text not null references runs(id) on delete cascade,
  n int not null,
  snap jsonb not null,
  primary key (run_id, n)
);
create table reviews (
  id int generated always as identity primary key,
  run_id text not null references runs(id) on delete cascade,
  key text not null,
  member_id int not null references members(id),
  grade text not null check (grade in ('right','inexact','wrong','useless','invented','missed')),
  expected boolean not null,
  reason text,
  fix text,
  at timestamptz not null default now(),
  check (grade = 'right' or reason is not null),
  check (grade <> 'inexact' or fix is not null)
);
create index reviews_key on reviews (run_id, key, id);
-- Сайт целиком попадает либо в обучение, либо в экзамен, и это решается один раз.
create table sites (
  host text primary key,
  split text not null check (split in ('train','exam')),
  at timestamptz not null default now()
);
create table examples (
  id int generated always as identity primary key,
  run_id text not null references runs(id) on delete cascade,
  key text not null,
  rule text not null,
  expected boolean not null,
  fix text,
  advice jsonb,
  trust text not null check (trust in ('high','medium')),
  site text not null references sites(host),
  country text not null default '',
  niche text not null default '',
  consent_id int not null references consents(id),
  excluded boolean not null default false,
  at timestamptz not null default now(),
  unique (run_id, key)
);
create function example_allowed() returns trigger language plpgsql as $$ declare c record; r record; begin
  select project_id, demo into r from runs where id = new.run_id;
  if r.demo then raise exception 'Учебный разбор нельзя брать в примеры'; end if;
  select id, allowed into c from consents where project_id = r.project_id order by id desc limit 1;
  if c.id is null or not c.allowed or c.id <> new.consent_id then raise exception 'Нет действующего согласия на дообучение'; end if;
  return new;
end $$;
create trigger examples_allowed before insert on examples for each row execute function example_allowed();
create table set_items (
  set_id int not null references sets(id) on delete cascade,
  example_id int not null references examples(id) on delete cascade,
  primary key (set_id, example_id)
);
create function set_item_allowed() returns trigger language plpgsql as $$ begin
  if tg_op = 'UPDATE' then raise exception 'Набор заморожен'; end if;
  if (select frozen from sets where id = new.set_id) then raise exception 'Набор заморожен'; end if;
  if (select s.split from examples e join sites s on s.host = e.site where e.id = new.example_id) = 'exam' then raise exception 'Экзаменационный пример нельзя брать в обучение'; end if;
  return new;
end $$;
create trigger set_items_allowed before insert or update on set_items for each row execute function set_item_allowed();
create table shadow (
  run_id text not null references runs(id) on delete cascade,
  version int not null references versions(n),
  added jsonb not null,
  removed jsonb not null,
  at timestamptz not null default now(),
  primary key (run_id, version)
);

-- База знаний: без источника и срока годности факт не сохранить.
create table facts (
  id int generated always as identity primary key,
  rule text not null,
  text text not null check (length(text) > 0),
  country text not null default '',
  language text not null default '',
  niche text not null default '',
  source_name text not null check (length(source_name) > 0),
  source_url text not null check (source_url ~ '^https?://'),
  valid_until date not null,
  state text not null default 'draft' check (state in ('draft','approved','archived')),
  author_id int not null references members(id),
  approved_by int references members(id),
  created_at timestamptz not null default now()
);
create table usage (
  id int generated always as identity primary key,
  at timestamptz not null default now(),
  what text not null check (what in ('run','exam')),
  version int,
  input bigint not null,
  output bigint not null,
  usd double precision not null
);
