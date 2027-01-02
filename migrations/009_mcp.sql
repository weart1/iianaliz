-- Подключения Claude по MCP. Без account_id это кабинет владельца платформы: тогда помним, кто из владельцев подключил.
create table mcp_links (
  id int generated always as identity primary key,
  account_id int references accounts(id) on delete cascade,
  member_id int references members(id) on delete cascade,
  app text not null,
  created_at timestamptz not null default now(),
  last_at timestamptz,
  check (num_nonnulls(account_id, member_id) = 1)
);
create index mcp_links_account on mcp_links (account_id);
-- Храним только отпечатки: по базе нельзя подключиться под чужим именем.
create table mcp_tokens (
  token text primary key,
  link_id int not null references mcp_links(id) on delete cascade,
  kind text not null check (kind in ('code','access','refresh')),
  client text not null,
  redirect text not null default '',
  challenge text not null default '',
  used_at timestamptz,
  expires_at timestamptz not null
);
create index mcp_tokens_link on mcp_tokens (link_id);
