-- Service status page: automatic reachability checks (VL-0005 partial, approved by the representative 2026-12-24).
-- 2026-12-24 本番適用済み（migration service_checks）。
-- Every 5 minutes pg_cron asks pg_net to GET each service's check_url; a minute later the answers are
-- stored in public.service_checks (no personal data: service, time, ok, HTTP status, response time).
-- Records older than 8 days are deleted. The status page reads only the summary from public.service_uptime().
-- Only https://*.vocalink-team.com/ URLs can be checked (check constraint), so an admin cannot point the
-- checker at an arbitrary host.
-- Rollback:
--   select cron.unschedule('service-checks-send'); select cron.unschedule('service-checks-collect');
--   drop function public.service_uptime(); drop function private.collect_service_checks();
--   drop function private.send_service_checks(); drop table private.service_check_requests;
--   drop table public.service_checks; alter table public.service_statuses drop column check_url;
--   (optionally) drop extension pg_cron; drop extension pg_net;
begin;

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

alter table public.service_statuses add column if not exists check_url text
  check (check_url is null or check_url ~ '^https://([a-z0-9-]+\.)*vocalink-team\.com/[A-Za-z0-9._~/-]*$');

create table public.service_checks (
  id bigint generated always as identity primary key,
  service_key text not null,
  checked_at timestamptz not null default now(),
  ok boolean not null,
  status_code integer,
  response_ms integer
);
create index service_checks_service_time_idx on public.service_checks (service_key, checked_at desc);
alter table public.service_checks enable row level security;
revoke all on table public.service_checks from public, anon, authenticated;
grant select on table public.service_checks to anon, authenticated;
create policy "service checks public read" on public.service_checks
  for select to anon, authenticated using (true);

create table private.service_check_requests (
  request_id bigint primary key,
  service_key text not null,
  requested_at timestamptz not null default now()
);
alter table private.service_check_requests enable row level security;
revoke all on table private.service_check_requests from public, anon, authenticated;

-- Store the answers to earlier requests. A request with no answer after 1 minute counts as down.
create function private.collect_service_checks() returns void
language plpgsql security definer set search_path = '' as $$
begin
  with done as (
    delete from private.service_check_requests q
    where exists (select 1 from net._http_response r where r.id = q.request_id)
       or q.requested_at < now() - interval '55 seconds'
    returning q.request_id, q.service_key, q.requested_at
  )
  insert into public.service_checks (service_key, checked_at, ok, status_code, response_ms)
  select d.service_key, d.requested_at,
    coalesce(not r.timed_out and r.error_msg is null
      and (r.status_code between 200 and 399 or r.status_code in (401, 403)), false),
    r.status_code,
    case when r.id is not null and not coalesce(r.timed_out, false) and r.error_msg is null
      then greatest(0, round(extract(epoch from (r.created - d.requested_at)) * 1000))::integer end
  from done d left join net._http_response r on r.id = d.request_id;
  delete from public.service_checks where checked_at < now() - interval '8 days';
end $$;

create function private.send_service_checks() returns void
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  perform private.collect_service_checks();
  for s in select service_key, check_url from public.service_statuses where check_url is not null loop
    insert into private.service_check_requests (request_id, service_key)
    values (net.http_get(url := s.check_url,
      headers := '{"User-Agent": "VOCALINK-TEAM status check"}'::jsonb,
      timeout_milliseconds := 10000), s.service_key);
  end loop;
end $$;
revoke all on function private.collect_service_checks() from public, anon, authenticated;
revoke all on function private.send_service_checks() from public, anon, authenticated;

-- Summary for the public status page: last result, uptime over 24 hours and 7 days,
-- and 96 buckets of 15 minutes for the last 24 hours (null = no data).
create function public.service_uptime() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with b as (
    select g.i, date_bin('15 minutes', now(), timestamptz '2000-01-01') - (95 - g.i) * interval '15 minutes' as t
    from generate_series(0, 95) g(i)
  ), keys as (
    select distinct service_key from public.service_checks where checked_at > now() - interval '7 days'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'service_key', k.service_key,
    'last', (select jsonb_build_object('at', c.checked_at, 'ok', c.ok, 'ms', c.response_ms, 'code', c.status_code)
             from public.service_checks c where c.service_key = k.service_key order by c.checked_at desc limit 1),
    'up24', (select round(100.0 * count(*) filter (where ok) / nullif(count(*), 0), 2)
             from public.service_checks c where c.service_key = k.service_key and c.checked_at > now() - interval '24 hours'),
    'up7', (select round(100.0 * count(*) filter (where ok) / nullif(count(*), 0), 2)
            from public.service_checks c where c.service_key = k.service_key and c.checked_at > now() - interval '7 days'),
    'buckets', (select jsonb_agg(jsonb_build_array(
                  (select count(*) from public.service_checks c where c.service_key = k.service_key
                     and c.checked_at >= b.t and c.checked_at < b.t + interval '15 minutes'),
                  (select count(*) filter (where ok) from public.service_checks c where c.service_key = k.service_key
                     and c.checked_at >= b.t and c.checked_at < b.t + interval '15 minutes')) order by b.i) from b)
  )), '[]'::jsonb) from keys k;
$$;
revoke all on function public.service_uptime() from public;
grant execute on function public.service_uptime() to anon, authenticated;

update public.service_statuses set check_url = case service_key
  when 'official-site' then 'https://www.vocalink-team.com/'
  when 'siteguard' then 'https://siteguard.vocalink-team.com/'
  when 'vocal-check' then 'https://vocal-check.vocalink-team.com/' end
where service_key in ('official-site', 'siteguard', 'vocal-check');

select cron.schedule('service-checks-send', '*/5 * * * *', 'select private.send_service_checks()');
select cron.schedule('service-checks-collect', '1-59/5 * * * *', 'select private.collect_service_checks()');

commit;
