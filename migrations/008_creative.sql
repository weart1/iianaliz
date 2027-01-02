-- Оценка рекламного креатива: картинка, карусель или кадры видео. Ссылок у такого анализа нет, поэтому данные лежат отдельно.
alter table runs drop constraint runs_kind_check;
alter table runs add constraint runs_kind_check check (kind in ('landing','quiz','funnel','creative'));
alter table runs add column creative jsonb;
