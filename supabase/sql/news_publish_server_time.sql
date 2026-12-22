-- NEWS: decide the time of an immediate publish with the database clock.
--
-- The publishing tool sends published_at from the editor's own clock. When
-- that clock runs ahead of the server, an article saved with "今すぐ公開"
-- stays hidden (RLS shows only published_at <= now()) until the server
-- catches up. This trigger clamps such a future timestamp to now().
--
-- Only immediate publishes are touched: status = 'published' with
-- scheduled_at null. Scheduled posts carry scheduled_at and keep their
-- future time. Drafts, archives and past timestamps are left unchanged.
-- Runs BEFORE the existing AFTER audit/revision triggers, so history
-- records the stored value.

create or replace function private.news_article_publish_server_time()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.status = 'published'
     and new.scheduled_at is null
     and new.published_at is not null
     and new.published_at > now() then
    new.published_at := now();
  end if;
  return new;
end;
$$;

revoke all on function private.news_article_publish_server_time() from public, anon, authenticated;

drop trigger if exists news_article_publish_server_time on public.news_articles;
create trigger news_article_publish_server_time
before insert or update on public.news_articles
for each row execute function private.news_article_publish_server_time();

-- Rollback:
-- drop trigger if exists news_article_publish_server_time on public.news_articles;
-- drop function if exists private.news_article_publish_server_time();
