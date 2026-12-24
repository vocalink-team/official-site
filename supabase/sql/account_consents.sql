-- VOCALINK ACCOUNT: record which version of the terms and privacy policy each person agreed to at sign-up.
-- The sign-up form sends terms_version / privacy_version in the user metadata; the existing
-- 2026-12-24 本番適用済み（migration account_consents）。
-- handle_new_user trigger copies them here with the server's time. Clients can read their own
-- records but can never write, change or delete them. Accounts created by an administrator
-- (invitations) have no consent row, because the person did not use the sign-up form.
-- The rows are removed together with the account (on delete cascade), matching the privacy
-- policy ("VOCALINK ACCOUNTの情報：アカウントが削除されるまで").
-- Rollback:
--   restore handle_new_user from the "previous definition" comment below, then
--   drop table public.account_consents;
begin;

create table public.account_consents (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  terms_version text not null check (terms_version ~ '^\d{4}-\d{2}-\d{2}$'),
  privacy_version text not null check (privacy_version ~ '^\d{4}-\d{2}-\d{2}$'),
  source text not null default 'signup' check (source in ('signup')),
  consented_at timestamptz not null default now()
);
create index account_consents_user_idx on public.account_consents (user_id, consented_at desc);

alter table public.account_consents enable row level security;
revoke all on table public.account_consents from public, anon, authenticated;
grant select on table public.account_consents to authenticated;
create policy "account consents own read" on public.account_consents
  for select to authenticated using (user_id = (select auth.uid()));
create policy "account consents admin read" on public.account_consents
  for select to authenticated using ((select private.is_vocalink_admin()));

-- previous definition:
--   begin insert into public.profiles (id, display_name) values (new.id,
--     coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1)))
--   on conflict (id) do nothing; return new; end;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_terms text := new.raw_user_meta_data->>'terms_version';
  v_privacy text := new.raw_user_meta_data->>'privacy_version';
begin
  insert into public.profiles (id, display_name)
    values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
    on conflict (id) do nothing;
  if v_terms ~ '^\d{4}-\d{2}-\d{2}$' and v_privacy ~ '^\d{4}-\d{2}-\d{2}$' then
    insert into public.account_consents (user_id, terms_version, privacy_version)
      values (new.id, v_terms, v_privacy);
  end if;
  return new;
end $$;

commit;
