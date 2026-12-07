begin;
create table if not exists public.waitlist_signups (
 email text primary key check (email=lower(btrim(email)) and length(email)<=254),
 source text not null check (source in ('landing','account')),
 consent_version text not null default 'early-access-v1',
 created_at timestamptz not null default now()
);
create table if not exists public.waitlist_rate_limits (
 bucket text not null,
 hour timestamptz not null,
 attempts integer not null,
 primary key(bucket,hour)
);
alter table public.waitlist_signups enable row level security;
alter table public.waitlist_rate_limits enable row level security;
revoke all on public.waitlist_signups,public.waitlist_rate_limits from anon,authenticated;
create or replace function public.join_dardo_waitlist(p_email text,p_source text,p_bucket text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 if p_email is null or length(p_email)>254 or p_email<>lower(btrim(p_email)) or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or p_source not in ('landing','account') or p_bucket !~ '^[0-9a-f]{64}$' then return false; end if;
 delete from public.waitlist_rate_limits where hour < now()-interval '48 hours';
 insert into public.waitlist_rate_limits(bucket,hour,attempts) values(p_bucket,date_trunc('hour',now()),1)
 on conflict(bucket,hour) do update set attempts=least(public.waitlist_rate_limits.attempts+1,21)
 returning attempts into n;
 if n>20 then return false; end if;
 insert into public.waitlist_signups(email,source) values(p_email,p_source) on conflict(email) do nothing;
 return true;
end; $$;
revoke all on function public.join_dardo_waitlist(text,text,text) from public,anon,authenticated;
grant execute on function public.join_dardo_waitlist(text,text,text) to service_role;
grant select,insert,update,delete on public.waitlist_signups,public.waitlist_rate_limits to service_role;
commit;
