-- 本人が退会できるかを、「従業員」ロールの有無で判断する（withdraw_my_account.sql の判断を置き換える）。
-- 2026-12-24 本番適用済み（migration withdraw_by_role）。
-- 「従業員」ロール＝従業員ポータルのリンクを表示するロール。ポータルの利用可・停止に合わせて付け外しされる。
-- 管理者と最高管理者は、サイトを管理できる人がいなくなるのを防ぐため、ロールに関係なく退会できない。
-- Rollback:
--   withdraw_my_account.sql の private.withdraw_my_account を create or replace で戻す。
--   drop function public.my_withdrawal_block(); drop function private.my_withdrawal_block();
begin;
-- 退会できない理由。退会できるときはnull。
create function private.my_withdrawal_block() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or auth.jwt()->>'client_id' is not null then 'signin'
    when exists (select 1 from auth.users u where u.id = auth.uid() and u.raw_app_meta_data->>'role' in ('admin', 'super_admin'))
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin', 'super_admin'))
      or exists (select 1 from public.team_members m where m.user_id = auth.uid() and m.role_key in ('admin', 'super_admin')) then 'admin'
    when exists (
      select 1 from public.account_role_members rm
      join public.account_service_roles sr on sr.role_id = rm.role_id
      join public.account_services s on s.id = sr.service_id
      where rm.user_id = auth.uid() and s.url like 'https://portal.vocalink-team.com%') then 'employee'
    when exists (select 1 from public.signature_documents d where d.owner_id = auth.uid()) then 'signatures'
  end;
$$;
create function public.my_withdrawal_block() returns text
language sql stable set search_path = '' as $$ select private.my_withdrawal_block(); $$;
revoke all on function private.my_withdrawal_block() from public, anon;
revoke all on function public.my_withdrawal_block() from public, anon;
grant execute on function private.my_withdrawal_block() to authenticated;
grant execute on function public.my_withdrawal_block() to authenticated;

create or replace function private.withdraw_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_block text;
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
  perform 1 from auth.users u where u.id = v_user for update;
  if not found then
    raise exception 'sign-in required' using errcode = '42501';
  end if;
  v_block := private.my_withdrawal_block();
  if v_block is not null then
    raise exception 'withdrawal is not available' using errcode = 'P0001', detail = v_block;
  end if;
  -- 記事や記録は残し、作成者の情報だけを外す。
  update public.news_articles set
    created_by = nullif(created_by, v_user), updated_by = nullif(updated_by, v_user)
    where v_user in (created_by, updated_by);
  update public.news_article_revisions set edited_by = null where edited_by = v_user;
  update public.news_audit_logs set actor_id = null where actor_id = v_user;
  delete from public.team_members where user_id = v_user;
  delete from auth.users where id = v_user;
  insert into public.team_audit_logs (actor_id, action, target_type, target_id, details)
    values (null, 'WITHDRAW_ACCOUNT', 'account', v_user::text, '{}'::jsonb);
end $$;
commit;
