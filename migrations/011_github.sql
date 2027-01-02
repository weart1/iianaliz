-- Вход через GitHub. Номер человека не меняется, даже если он сменит имя или почту.
alter table accounts add column github_id text unique;
