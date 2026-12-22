-- Scheduled maintenance window for service_statuses (admin.html → サービス提供状況).
-- While now() is in [maintenance_starts_at, maintenance_ends_at) the public pages
-- show the maintenance screen (maintenance.js) and status.html shows メンテナンス.
-- Before the window starts, public pages show an announcement banner (up to 7 days ahead).
-- Existing RLS applies unchanged: public SELECT, admin-only UPDATE.

alter table public.service_statuses
  add column if not exists maintenance_starts_at timestamptz,
  add column if not exists maintenance_ends_at timestamptz;

alter table public.service_statuses drop constraint if exists service_statuses_maintenance_window_check;
alter table public.service_statuses add constraint service_statuses_maintenance_window_check
  check (
    (maintenance_starts_at is null and maintenance_ends_at is null)
    or (maintenance_starts_at is not null and (maintenance_ends_at is null or maintenance_ends_at > maintenance_starts_at))
  );

-- Rollback:
-- alter table public.service_statuses drop constraint if exists service_statuses_maintenance_window_check;
-- alter table public.service_statuses drop column if exists maintenance_ends_at, drop column if exists maintenance_starts_at;
