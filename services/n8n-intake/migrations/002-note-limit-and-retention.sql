-- #194: one customer note per address per day, and a retention job.
-- Safe to run more than once. Run as the postgres superuser against n8n_intake:
--   docker exec -i postgres psql -U postgres -d n8n_intake -v ON_ERROR_STOP=1 \
--     < services/n8n-intake/migrations/002-note-limit-and-retention.sql

-- One row per (address, day) a "we got your request" note went out. The address
-- is stored as md5(lower(address)): the row only has to answer "was this one
-- already sent today", and the purge removes it after two days.
create table if not exists intake_note_sent (
  addr_hash text not null check (addr_hash ~ '^[0-9a-f]{32}$'),
  day       date not null,
  primary key (addr_hash, day)
);
revoke all on intake_note_sent from public;
grant select, insert on intake_note_sent to n8n_intake;

-- The workflow role cannot delete (schema.sql grants it select, insert and
-- update only). This function is its one way to delete, and it deletes only:
--   requests older than keep_days (at least 7, so a wrong unit cannot wipe
--   requests the owner has not seen yet),
--   note claims and hourly counters older than two days.
-- security definer: it runs as its owner (postgres), with a fixed search_path.
create or replace function intake_purge(keep_days int)
returns table (requests bigint, notes bigint, hours bigint)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r bigint;
  n bigint;
  h bigint;
begin
  if keep_days is null or keep_days < 7 then
    raise exception 'intake_purge: keep_days must be at least 7, got %', keep_days;
  end if;
  delete from intake_requests where created_at < now() - make_interval(days => keep_days);
  get diagnostics r = row_count;
  delete from intake_note_sent where day < current_date - 2;
  get diagnostics n = row_count;
  delete from intake_rate where hour < now() - interval '2 days';
  get diagnostics h = row_count;
  return query select r, n, h;
end;
$$;
revoke all on function intake_purge(int) from public;
grant execute on function intake_purge(int) to n8n_intake;
