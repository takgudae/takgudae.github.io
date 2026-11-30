begin;
create schema if not exists takgu_metrics;
revoke all on schema takgu_metrics from public, anon, authenticated;
create table if not exists takgu_metrics.activity (
  device uuid primary key,
  seen_at timestamptz not null default now()
);
create index if not exists activity_seen_at on takgu_metrics.activity(seen_at);
alter table takgu_metrics.activity enable row level security;

create or replace function public.takgu_usage_pulse(p_device uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into takgu_metrics.activity(device) values(p_device)
  on conflict(device) do update set seen_at=now()
    where takgu_metrics.activity.seen_at < now()-interval '30 seconds';
  delete from takgu_metrics.activity where seen_at < now()-interval '1 day';
end;
$$;

create or replace function public.takgu_usage_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'active', (select count(*) from takgu_metrics.activity where seen_at >= now()-interval '5 minutes'),
    'members', (select count(*) from auth.users where confirmed_at is not null and is_anonymous is not true and deleted_at is null)
  );
$$;
revoke all on function public.takgu_usage_pulse(uuid), public.takgu_usage_stats() from public, anon, authenticated;
grant execute on function public.takgu_usage_pulse(uuid), public.takgu_usage_stats() to service_role;
commit;
