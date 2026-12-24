-- メンバー管理画面から、VOCALINK ACCOUNTを完全に削除する関数。最高管理者だけが使える。
-- 2026-12-23 本番適用済み（migration admin_delete_account）。
-- 記事・契約などの記録は残し、作成者の情報だけを外す。操作ログには削除した人が残る。
-- 操作ログにメールを残さない定義に、team_audit_log_privacy.sql で置き換える。
-- 電子署名の書類はアカウントと一緒に消えてしまうため、書類がある場合は削除しない。
-- 従業員ポータルのアカウントは別のデータベースにあり、ここでは消えない。
-- Rollback:
--   drop function public.admin_delete_account(uuid, text);
--   drop function private.admin_delete_account(uuid, text);
begin;
create function private.admin_delete_account(p_user uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not private.is_vocalink_super_admin() then
    raise exception 'super admin permission required' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'own account cannot be deleted' using errcode = 'P0001', detail = 'self';
  end if;
  select u.email into v_email from auth.users u where u.id = p_user for update;
  -- 画面で確認した相手と一致するときだけ進める。
  if v_email is null or lower(v_email) is distinct from lower(btrim(p_email)) then
    raise exception 'account does not match' using errcode = 'P0001', detail = 'mismatch';
  end if;
  if exists (select 1 from public.signature_documents d where d.owner_id = p_user) then
    raise exception 'account owns signature documents' using errcode = 'P0001', detail = 'signatures';
  end if;
  update public.news_articles set
    created_by = nullif(created_by, p_user), updated_by = nullif(updated_by, p_user)
    where p_user in (created_by, updated_by);
  update public.news_article_revisions set edited_by = null where edited_by = p_user;
  update public.news_audit_logs set actor_id = null where actor_id = p_user;
  delete from public.team_members where user_id = p_user;
  delete from auth.users where id = p_user;
  insert into public.team_audit_logs (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'DELETE_ACCOUNT', 'account', p_user::text, jsonb_build_object('email', v_email));
end $$;
create function public.admin_delete_account(p_user uuid, p_email text) returns void
language sql set search_path = '' as $$ select private.admin_delete_account(p_user, p_email); $$;
revoke all on function private.admin_delete_account(uuid, text) from public, anon;
revoke all on function public.admin_delete_account(uuid, text) from public, anon;
grant execute on function private.admin_delete_account(uuid, text) to authenticated;
grant execute on function public.admin_delete_account(uuid, text) to authenticated;
commit;
