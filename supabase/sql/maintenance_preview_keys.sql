-- Maintenance preview keys: admins issue and revoke preview URLs that let a
-- browser skip the public maintenance screen (maintenance.js).
--
-- Only the SHA-256 hex digest of each key is stored; the key itself is shown
-- to the issuing admin once and never saved. Anonymous visitors can only ask
-- whether a given digest is currently valid (true/false), never list keys.
-- Note: the maintenance screen is a client-side overlay over public static
-- pages, so this is a convenience gate, not access control for the content.

create table if not exists public.maintenance_preview_keys (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 60),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.maintenance_preview_keys enable row level security;
revoke all on public.maintenance_preview_keys from public, anon, authenticated;
grant select, insert, update on public.maintenance_preview_keys to authenticated;

drop policy if exists maintenance_preview_keys_admin_select on public.maintenance_preview_keys;
create policy maintenance_preview_keys_admin_select on public.maintenance_preview_keys
  for select to authenticated using (private.is_vocalink_admin());
drop policy if exists maintenance_preview_keys_admin_insert on public.maintenance_preview_keys;
create policy maintenance_preview_keys_admin_insert on public.maintenance_preview_keys
  for insert to authenticated with check (private.is_vocalink_admin());
drop policy if exists maintenance_preview_keys_admin_update on public.maintenance_preview_keys;
create policy maintenance_preview_keys_admin_update on public.maintenance_preview_keys
  for update to authenticated using (private.is_vocalink_admin()) with check (private.is_vocalink_admin());
-- No DELETE policy: revoke instead, so the issue history stays.

create or replace function public.check_maintenance_preview(p_hash text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_hash is not null
     and p_hash ~ '^[0-9a-f]{64}$'
     and exists (
       select 1 from public.maintenance_preview_keys k
       where k.key_hash = p_hash and k.revoked_at is null and k.expires_at > now()
     );
$$;
revoke all on function public.check_maintenance_preview(text) from public;
grant execute on function public.check_maintenance_preview(text) to anon, authenticated;

-- Keep the preview URL issued on 2026-12-22 working until it is revoked.
insert into public.maintenance_preview_keys (label, key_hash, expires_at, created_by)
values ('初期キー（2026-12-22発行）', 'ef9644a367a52588a9e1f87f3714a7b02b2da51ddcdf30ec5a568d18efe4d3c4', now() + interval '30 days', null)
on conflict (key_hash) do nothing;

-- Rollback:
-- drop function if exists public.check_maintenance_preview(text);
-- drop table if exists public.maintenance_preview_keys;
