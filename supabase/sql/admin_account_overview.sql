-- 管理画面「アカウント登録状況」用の読み取り専用関数。
-- 2026-12-22 本番適用済み（migration admin_account_overview）。
-- ロールの列（id, role_ids）は 2026-12-23 に account_roles.sql と同時に追加（account_roles の表が必要）。
-- auth.users は画面から直接読めないため、admin / super_admin だけに必要な項目を返す。
-- パスワードやトークンなどの認証情報は返さない。テーブルやデータは変更しない。
-- 連携サービスに渡したトークン（client_id付き）は is_vocalink_admin() が拒否する。
-- Rollback:
--   drop function public.admin_account_overview();
--   drop function private.admin_account_overview();
begin;
create or replace function private.admin_account_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_vocalink_admin() then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from auth.users u where u.deleted_at is null),
    'confirmed', (select count(*) from auth.users u where u.deleted_at is null and u.email_confirmed_at is not null),
    'last_7_days', (select count(*) from auth.users u where u.deleted_at is null and u.created_at >= now() - interval '7 days'),
    -- 件数は全体、一覧は新しい順に500件まで。
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (
      select u.id, u.created_at, u.email,
        array(select m.role_id from public.account_role_members m where m.user_id = u.id) as role_ids,
        coalesce(nullif(p.display_name, ''), nullif(u.raw_user_meta_data->>'display_name', '')) as display_name,
        u.email_confirmed_at is not null as confirmed,
        u.last_sign_in_at,
        case
          when tm.user_id is not null and tm.status = 'active' then tm.role_key
          when tm.user_id is not null then 'inactive'
          when u.raw_app_meta_data->>'role' in ('admin','super_admin') then u.raw_app_meta_data->>'role'
          when p.role in ('admin','super_admin') then p.role
        end as role
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join lateral (select t.user_id, t.status, t.role_key from public.team_members t
        where t.user_id = u.id limit 1) tm on true
      where u.deleted_at is null
      order by u.created_at desc limit 500) a), '[]'::jsonb));
end; $$;
create or replace function public.admin_account_overview()
returns jsonb language sql stable set search_path = '' as $$
  select private.admin_account_overview();
$$;
revoke all on function private.admin_account_overview() from public, anon;
revoke all on function public.admin_account_overview() from public, anon;
grant execute on function private.admin_account_overview() to authenticated;
grant execute on function public.admin_account_overview() to authenticated;
commit;
