create table if not exists projects (
  id text primary key,
  profile jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists runs (
  id text primary key,
  project_id text not null references projects(id) on delete cascade,
  kind text not null check (kind in ('landing','quiz','funnel')),
  device text not null check (device in ('phone','desktop')),
  title text not null,
  steps jsonb not null,
  -- Профиль рынка на момент запуска: старый разбор не меняется, если профиль потом поправили.
  profile jsonb not null,
  demo boolean not null default false,
  state text not null default 'queued' check (state in ('queued','running','done','failed')),
  stage text not null default '',
  error text,
  result jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists runs_queue on runs (created_at) where state = 'queued';
create index if not exists runs_recent on runs (project_id, created_at desc);
-- Журнал решений по советам. Строки только добавляются: это материал для будущего дообучения.
create table if not exists decisions (
  id bigint generated always as identity primary key,
  run_id text not null references runs(id) on delete cascade,
  finding_id text not null,
  status text not null check (status in ('new','accepted','dismissed','done')),
  reason text,
  at timestamptz not null default now()
);
create index if not exists decisions_run on decisions (run_id, finding_id, id desc);
