-- service_role privileges, granted explicitly (DECISIONS.md D-026).
--
-- Supabase projects created from late 2026 no longer give the Data API roles access to new tables by default:
-- service_role gets only TRUNCATE/REFERENCES/TRIGGER/MAINTAIN on new tables and nothing on sequences.
-- 20261128000002 already revokes anon/authenticated's defaults and every migration grants those two
-- explicitly, but service_role (the secret key: Inngest functions, metering, error recording, the admin
-- dashboard, the crawler and the harvester) relied on the old default and could read 0 of 39 tables.
--
-- service_role bypasses RLS and is only used server-side (CLAUDE.md, createAdminClient rules), so it gets
-- full DML on every table and sequence in public, now and for tables later migrations create.
-- anon and authenticated are not touched. Functions keep their explicit grants: the default ACL for
-- functions still includes service_role, and the ones revoked from it (is_admin, save_vault) run as the user.

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;

alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public
  grant usage, select, update on sequences to service_role;
