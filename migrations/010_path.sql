-- Общий анализ рекламы и страницы, на которую она ведёт. Куда ведёт реклама, записано в creative.
alter table runs drop constraint runs_kind_check;
alter table runs add constraint runs_kind_check check (kind in ('landing','quiz','funnel','creative','path'));
