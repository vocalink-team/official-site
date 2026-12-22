-- VOCALINK ACCOUNT: apply BEFORE enabling the OAuth 2.1 server on this project.
-- Applied to production on 2026-12-22 (migration vocalink_account_oauth_scope).
-- Access tokens issued to connected services (they carry a client_id claim) are
-- ordinary user tokens. Without this, a token handed to a connected service for an
-- administrator could read and change contracts, finance, customers and so on.
-- Every administrative policy resolves the caller through this function, so
-- returning no role here limits those tokens to signing in.
-- Everything after the client_id line is identical to official_access_hardening.sql.
-- Rollback: re-run the function definition in official_access_hardening.sql
-- (only after the OAuth server is disabled).
begin;
create or replace function private.current_official_role()
returns text language plpgsql stable security definer set search_path = '' as $$
declare member_role text; member_status text; legacy_role text;
begin
  if auth.uid() is null then return null; end if;
  if auth.jwt()->>'client_id' is not null then return null; end if;
  select tm.role_key,tm.status into member_role,member_status
    from public.team_members tm where tm.user_id=auth.uid();
  if found then
    if member_status='active' then return member_role; end if;
    return null;
  end if;
  -- Read current server-owned metadata rather than stale JWT role claims.
  select u.raw_app_meta_data->>'role' into legacy_role from auth.users u where u.id=auth.uid();
  if not found then return null; end if;
  if legacy_role in ('admin','super_admin') then return legacy_role; end if;
  -- profiles.role is not INSERT/UPDATE writable by authenticated clients.
  select p.role into legacy_role from public.profiles p where p.id=auth.uid();
  if legacy_role in ('admin','super_admin') then return legacy_role; end if;
  return null;
end; $$;
revoke all on function private.current_official_role() from public,anon;
grant execute on function private.current_official_role() to authenticated;
commit;
