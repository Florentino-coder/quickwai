-- AI reply helper: daily quota per AI code and a label-only usage log.
-- Only the Edge Function (service role) touches these tables. RLS is on with no policies,
-- so the anon and authenticated keys can read or write nothing.

create table if not exists public.ai_usage (
  code_id text not null,
  day date not null,
  count int not null default 0,
  primary key (code_id, day)
);

-- Labels only. Never store chat text, names or replies here.
create table if not exists public.ai_logs (
  id bigint generated always as identity primary key,
  code_id text not null,
  machine_id text,
  intent text,
  set_ids text[],
  miss boolean,
  ms int,
  created_at timestamptz not null default now()
);

create index if not exists ai_logs_code_created on public.ai_logs (code_id, created_at desc);

alter table public.ai_usage enable row level security;
alter table public.ai_logs enable row level security;

-- Adds one use for (code, day) and returns the new count, or -1 when the count is already
-- at the limit (nothing is added then). One statement, so two calls at once cannot both pass.
create or replace function public.ai_take_quota(p_code text, p_day date, p_limit int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if p_limit is null or p_limit < 1 then
    return -1;
  end if;
  insert into public.ai_usage as u (code_id, day, count)
  values (p_code, p_day, 1)
  on conflict (code_id, day) do update
    set count = u.count + 1
    where u.count < p_limit
  returning u.count into v_count;
  return coalesce(v_count, -1);
end;
$$;

revoke all on function public.ai_take_quota(text, date, int) from public, anon, authenticated;
grant execute on function public.ai_take_quota(text, date, int) to service_role;
