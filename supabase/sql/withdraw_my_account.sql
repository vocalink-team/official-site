-- 本人がVOCALINK ACCOUNTを退会（完全に削除）する関数。アカウント画面から使う。
-- 2026-12-24 本番適用済み（migration withdraw_my_account）。
-- 5分以内にパスワードでログインし直した本人だけが実行できる。連携先サービスのトークンでは実行できない。
-- メンバーは従業員ポータルの停止や記録の引き継ぎが必要なため、ここでは退会できない（管理者が削除する）。
-- 退会できるかの判断は、withdraw_by_role.sql で「従業員」ロールの有無に置き換える。
-- 電子署名の書類はアカウントと一緒に消えてしまうため、書類がある場合も退会できない。
-- 操作ログには退会があったこととIDだけを残し、メールアドレスは残さない。
-- Rollback:
--   drop function public.withdraw_my_account();
--   drop function private.withdraw_my_account();
begin;
create function private.withdraw_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_app_role text;
begin
  if v_user is null or auth.jwt()->>'client_id' is not null then
    raise exception 'sign-in required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(
      case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) a
    where a->>'method' = 'password'
      and (a->>'timestamp')::numeric > extract(epoch from now()) - 300
  ) then
    raise exception 'recent password sign-in required' using errcode = 'P0001', detail = 'reauth';
  end if;
  select coalesce(u.raw_app_meta_data->>'role', '') into v_app_role from auth.users u where u.id = v_user for update;
  if not found then
    raise exception 'sign-in required' using errcode = '42501';
  end if;
  if v_app_role in ('admin', 'super_admin')
    or exists (select 1 from public.profiles p where p.id = v_user and p.role in ('admin', 'super_admin'))
    or exists (select 1 from public.team_members m where m.user_id = v_user) then
    raise exception 'team members cannot withdraw here' using errcode = 'P0001', detail = 'member';
  end if;
  if exists (select 1 from public.signature_documents d where d.owner_id = v_user) then
    raise exception 'account owns signature documents' using errcode = 'P0001', detail = 'signatures';
  end if;
  -- 以前メンバーだった人の記事や記録は残し、作成者の情報だけを外す。
  update public.news_articles set
    created_by = nullif(created_by, v_user), updated_by = nullif(updated_by, v_user)
    where v_user in (created_by, updated_by);
  update public.news_article_revisions set edited_by = null where edited_by = v_user;
  update public.news_audit_logs set actor_id = null where actor_id = v_user;
  delete from auth.users where id = v_user;
  insert into public.team_audit_logs (actor_id, action, target_type, target_id, details)
    values (null, 'WITHDRAW_ACCOUNT', 'account', v_user::text, '{}'::jsonb);
end $$;
create function public.withdraw_my_account() returns void
language sql set search_path = '' as $$ select private.withdraw_my_account(); $$;
revoke all on function private.withdraw_my_account() from public, anon;
revoke all on function public.withdraw_my_account() from public, anon;
grant execute on function private.withdraw_my_account() to authenticated;
grant execute on function public.withdraw_my_account() to authenticated;
commit;
