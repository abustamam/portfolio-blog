-- Run once as the postgres superuser. See docs/n8n-intake-setup.md.
-- Two databases on the existing postgres container:
--   n8n         n8n's own tables (workflows, encrypted credentials, executions)
--   n8n_intake  the intake requests the workflow stores
-- Passwords are passed as psql variables, never written into this file:
--   docker exec -i postgres psql -U postgres -v ON_ERROR_STOP=1 \
--     -v n8n_pw="$N8N_DB_PW" -v intake_pw="$INTAKE_DB_PW" < services/n8n-intake/schema.sql
-- Not idempotent for the roles and databases: run it once.

-- 1. Roles and databases
create role n8n login password :'n8n_pw';
create database n8n owner n8n;
revoke connect on database n8n from public;

create role n8n_intake login password :'intake_pw';
create database n8n_intake;
revoke connect on database n8n_intake from public;
grant connect on database n8n_intake to n8n_intake;

\connect n8n_intake

-- 2. Intake requests. The approval link holds only `id`; the draft and the
-- recipient live here. Status moves new -> awaiting_approval -> sending -> sent.
create table if not exists intake_requests (
  id           text primary key check (id ~ '^[0-9a-f]{32}$'),
  created_at   timestamptz not null default now(),
  name         text not null check (char_length(name) between 1 and 120),
  email        text not null check (char_length(email) <= 160),
  message      text not null check (char_length(message) between 1 and 2000),
  vertical     text check (char_length(vertical) <= 60),
  summary      text,
  priority     text check (priority in ('low', 'normal', 'high', 'urgent')),
  draft_reply  text,
  status       text not null default 'new' check (status in ('new', 'awaiting_approval', 'sending', 'sent')),
  approved_at  timestamptz,
  sent_at      timestamptz,
  reminded_at  timestamptz
);
-- Added for the site's automation inquiry form (#183). Nullable, and written
-- as `add column if not exists`, so the same two lines migrate a database that
-- already holds requests (the rest of this file is not re-runnable; see
-- docs/n8n-intake-setup.md, "Owner steps for the inquiry and demo routes").
alter table intake_requests add column if not exists business text check (char_length(business) <= 120);
alter table intake_requests add column if not exists source text check (char_length(source) <= 40);
create index if not exists intake_requests_status_created on intake_requests (status, created_at);
create index if not exists intake_requests_created on intake_requests (created_at);

revoke all on intake_requests from public;
-- Select, insert and update only: the workflow can never delete a request.
grant select, insert, update on intake_requests to n8n_intake;

-- Atomic per-clock-hour counter for the global cap: one small row per hour.
create table if not exists intake_rate (hour timestamptz primary key, n int not null);
revoke all on intake_rate from public;
grant select, insert, update on intake_rate to n8n_intake;
