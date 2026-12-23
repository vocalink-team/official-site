-- VOCALINK ACCOUNTのロールと、ロールごとに見せるサービス。
-- 2026-12-23 本番適用済み（migration account_roles）。アカウント一覧の関数の更新も同時に適用。
-- Rollback（作成したロールと設定は消える。先に画面を戻し、admin_account_overview.sql の旧版を再適用する）:
--   drop function public.admin_save_account_service(uuid, text, text, text, boolean, boolean, integer, uuid[]);
--   drop function public.admin_set_account_roles(uuid, uuid[]);
--   drop function public.my_account_services();
--   drop function private.my_account_services();
--   drop table public.account_service_roles, public.account_services, public.account_role_members, public.account_roles;
-- 決めるのはアカウント画面の表示だけ。管理者権限（team_members）とは別で、
-- 各サービスに入れるかどうかは各サービスが判定する。
begin;

create table public.account_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (name = btrim(name) and char_length(name) between 1 and 30),
  color text not null default '#2457d6' check (color ~ '^#[0-9a-f]{6}$'),
  created_at timestamptz not null default now()
);
create table public.account_role_members (
  role_id uuid not null references public.account_roles(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_by uuid default auth.uid() references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (role_id, user_id)
);
create index account_role_members_user on public.account_role_members (user_id);
create table public.account_services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 50),
  url text not null check (url ~ '^https://[^[:space:]/]+' and char_length(url) <= 500),
  description text not null default '' check (char_length(description) <= 100),
  for_everyone boolean not null default false,
  enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create table public.account_service_roles (
  service_id uuid not null references public.account_services(id) on delete cascade,
  role_id uuid not null references public.account_roles(id) on delete cascade,
  primary key (service_id, role_id)
);
create index account_service_roles_role on public.account_service_roles (role_id);

-- 直接読み書きできるのは管理者だけ。
do $$
declare t text;
begin
  foreach t in array array['account_roles','account_role_members','account_services','account_service_roles'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy "administrators manage" on public.%I for all to authenticated using ((select private.is_vocalink_admin())) with check ((select private.is_vocalink_admin()))', t);
  end loop;
end $$;

-- 本人のロールと、見せてよいサービスだけを返す。
create function private.my_account_services() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  -- 連携先サービスに渡したトークンでは読めない。
  if me is null or auth.jwt() ->> 'client_id' is not null then
    raise exception 'sign-in required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'roles', coalesce((select jsonb_agg(jsonb_build_object('name', r.name, 'color', r.color) order by r.name)
      from public.account_roles r join public.account_role_members m on m.role_id = r.id where m.user_id = me), '[]'::jsonb),
    'services', coalesce((select jsonb_agg(jsonb_build_object('name', s.name, 'url', s.url, 'description', s.description) order by s.sort_order, s.name)
      from public.account_services s
      where s.enabled and (s.for_everyone or exists (
        select 1 from public.account_service_roles sr join public.account_role_members m on m.role_id = sr.role_id
        where sr.service_id = s.id and m.user_id = me))), '[]'::jsonb));
end $$;
create function public.my_account_services() returns jsonb
language sql stable set search_path = '' as $$ select private.my_account_services(); $$;

-- ロールの付け外しとサービスの保存は、途中で止まらないよう1回で行う。表の制限（RLS）も効く。
create function public.admin_set_account_roles(p_user uuid, p_roles uuid[]) returns void
language plpgsql set search_path = '' as $$
begin
  if not private.is_vocalink_admin() then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  delete from public.account_role_members where user_id = p_user and role_id <> all (coalesce(p_roles, '{}'));
  insert into public.account_role_members (role_id, user_id)
    select distinct r, p_user from unnest(p_roles) r on conflict do nothing;
end $$;
create function public.admin_save_account_service(
  p_id uuid, p_name text, p_url text, p_description text, p_for_everyone boolean, p_enabled boolean, p_sort_order integer, p_roles uuid[]
) returns uuid language plpgsql set search_path = '' as $$
declare v_id uuid;
begin
  if not private.is_vocalink_admin() then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.account_services (name, url, description, for_everyone, enabled, sort_order)
      values (p_name, p_url, p_description, p_for_everyone, p_enabled, p_sort_order) returning id into v_id;
  else
    update public.account_services set name = p_name, url = p_url, description = p_description,
      for_everyone = p_for_everyone, enabled = p_enabled, sort_order = p_sort_order
      where id = p_id returning id into v_id;
    if v_id is null then raise exception 'service not found' using errcode = 'P0002'; end if;
  end if;
  delete from public.account_service_roles where service_id = v_id;
  insert into public.account_service_roles (service_id, role_id)
    select distinct v_id, r from unnest(p_roles) r where not p_for_everyone;
  return v_id;
end $$;

revoke all on function private.my_account_services() from public, anon;
revoke all on function public.my_account_services() from public, anon;
revoke all on function public.admin_set_account_roles(uuid, uuid[]) from public, anon;
revoke all on function public.admin_save_account_service(uuid, text, text, text, boolean, boolean, integer, uuid[]) from public, anon;
grant execute on function private.my_account_services() to authenticated;
grant execute on function public.my_account_services() to authenticated;
grant execute on function public.admin_set_account_roles(uuid, uuid[]) to authenticated;
grant execute on function public.admin_save_account_service(uuid, text, text, text, boolean, boolean, integer, uuid[]) to authenticated;

-- 最初の設定：今の有効なメンバーを「従業員」にし、従業員ポータルを見せる。
with staff as (
  insert into public.account_roles (name) values ('従業員') returning id
), portal as (
  insert into public.account_services (name, url, description)
  values ('従業員ポータル', 'https://portal.vocalink-team.com/', '従業員用') returning id
), members as (
  insert into public.account_role_members (role_id, user_id, granted_by)
  select distinct staff.id, t.user_id, null::uuid from staff, public.team_members t
  where t.user_id is not null and t.status = 'active'
)
insert into public.account_service_roles (service_id, role_id) select portal.id, staff.id from portal, staff;

commit;
