-- 操作ログに、削除されたアカウントのメールアドレスを残さないようにする。
-- 2026-12-24 本番適用済み（migration team_audit_log_privacy）。適用時に、削除済みの人のアドレス23件を消した。
-- アカウントがある間は、誰への操作かを確認できるようにメールアドレスを記録する。
-- アカウントが削除されたら（退会・管理者による削除・ダッシュボードでの削除のどれでも）、
-- そのアドレスを操作ログから消す。操作の種類・日時・権限・状態・IDは残る。
-- admin_delete_account は admin_delete_account.sql の定義を置き換える（最後の記録だけが違う）。
-- Rollback（消したアドレスは戻らない）:
--   drop trigger trg_forget_log_email on auth.users;
--   admin_delete_account.sql の private.admin_delete_account を create or replace で戻す。
--   public.log_team_member_change から「delete かつアカウントなし」の分岐を外す。
--   drop function private.on_auth_user_deleted(); drop function private.forget_log_email(text);
begin;
create function private.forget_log_email(p_email text) returns void
language sql security definer set search_path = '' as $$
  update public.team_audit_logs set details = details - 'email'
    where lower(details->>'email') = lower(p_email);
$$;
revoke all on function private.forget_log_email(text) from public, anon, authenticated;

create function private.on_auth_user_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.forget_log_email(old.email);
  return null;
end $$;
revoke all on function private.on_auth_user_deleted() from public, anon, authenticated;
create trigger trg_forget_log_email after delete on auth.users
  for each row execute function private.on_auth_user_deleted();

create or replace function public.log_team_member_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.team_audit_logs(actor_id,action,target_type,target_id,details)
  values(auth.uid(), tg_op, 'team_member', coalesce(new.id,old.id)::text,
    jsonb_build_object('email',coalesce(new.email,old.email),'role',coalesce(new.role_key,old.role_key),'status',coalesce(new.status,old.status)));
  -- アカウントのない人を外したときは、あとで消すきっかけがないのでここで消す。
  if tg_op = 'DELETE' and not exists (select 1 from auth.users u where lower(u.email) = lower(old.email)) then
    perform private.forget_log_email(old.email);
  end if;
  return coalesce(new,old);
end $$;

create or replace function private.admin_delete_account(p_user uuid, p_email text) returns void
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
    values (auth.uid(), 'DELETE_ACCOUNT', 'account', p_user::text, '{}'::jsonb);
end $$;

-- すでに残っている、アカウントもメンバー登録もない人のアドレスを消す。
update public.team_audit_logs l set details = l.details - 'email'
  where l.details ? 'email'
    and not exists (select 1 from auth.users u where lower(u.email) = lower(l.details->>'email'))
    and not exists (select 1 from public.team_members m where lower(m.email) = lower(l.details->>'email'));
commit;
