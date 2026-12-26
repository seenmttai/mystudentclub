-- Offer groups: company-wise groups, "your group is ready" emails, one letter check at a time. 27 Dec 2026.
--
--   1. offer_claims.group_notified_at  when the student got their company link (on the page, or by email)
--      offer_claims.approval_mailed_at when a manually approved student with no group yet was told so
--   2. offer_take_group_mails()        the offer-verify Worker's 10-minute run: who to email now (marks them first)
--   3. offer_checks + offer_check_start()  one letter check at a time per account, so parallel requests cannot
--      run the AI many times
--   4. admin_offer_missing_groups()    counts waiting students per company, not per company and city
--
-- Needs 202610310001_offer_groups.sql first.
--
-- Reversible: yes. To undo, run:
--   drop function if exists public.offer_take_group_mails(integer), public.offer_check_start(uuid);
--   drop table if exists public.offer_checks;
--   alter table public.offer_claims drop column if exists group_notified_at,
--     drop column if exists approval_mailed_at, drop column if exists group_mail_tries;
--   then re-run 202610310001_offer_groups.sql (restores the per-city admin_offer_missing_groups()).
begin;

set local lock_timeout = '3s';

do $$
begin
  if to_regclass('public.offer_claims') is null then
    raise exception 'offer group mails: run 202610310001_offer_groups.sql first';
  end if;
end;
$$;

alter table public.offer_claims
  add column if not exists group_notified_at timestamptz,
  add column if not exists approval_mailed_at timestamptz,
  add column if not exists group_mail_tries smallint not null default 0;

create table if not exists public.offer_checks (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  started_at timestamptz not null default now()
);
alter table public.offer_checks enable row level security;
revoke all on public.offer_checks from anon, authenticated;

-- true: go ahead. false: this account's last check is still running. A check that never finished expires.
create or replace function public.offer_check_start(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.offer_checks as c (user_id) values (p_user_id)
  on conflict (user_id) do update set started_at = now() where c.started_at < now() - interval '5 minutes';
  return found;
end;
$$;

-- kind 'ready': a group for their company now exists. kind 'approved': an admin approved their letter and there is
-- no company group yet. Rows are marked before they are returned, so overlapping runs never mail twice; the Worker
-- clears the mark when a send fails. Five tries in all.
create or replace function public.offer_take_group_mails(p_limit integer default 20)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  with due as (
    select c.id, h.ready
    from public.offer_claims c
    cross join lateral (
      select exists (select 1 from public.offer_groups g
                     where g.active and g.company_key = c.company_key and g.category in (c.category, 'all')
                       and (g.city_key is null or g.city_key = c.city_key)) as ready
    ) h
    where c.status = 'verified' and c.group_notified_at is null and c.email is not null and c.group_mail_tries < 5
      and (h.ready or (c.reviewed_at is not null and c.approval_mailed_at is null))
      and not exists (select 1 from public.account_bans b where b.user_id = c.user_id and b.lifted_at is null)
    order by c.group_mail_tries, c.created_at
    limit greatest(coalesce(p_limit, 20), 0)
    for update of c skip locked
  ), taken as (
    update public.offer_claims c
       set group_notified_at = case when due.ready then now() else c.group_notified_at end,
           approval_mailed_at = case when due.ready then c.approval_mailed_at else now() end,
           group_mail_tries = c.group_mail_tries + 1
      from due where c.id = due.id
    returning c.id, c.email, c.name, c.company, case when due.ready then 'ready' else 'approved' end as kind
  )
  select coalesce(jsonb_agg(row_to_json(taken)), '[]'::jsonb) from taken;
$$;

revoke all on function public.offer_check_start(uuid), public.offer_take_group_mails(integer) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.offer_checks to service_role;
    grant execute on function public.offer_check_start(uuid), public.offer_take_group_mails(integer) to service_role;
  end if;
end;
$$;

-- Verified students whose company has no group yet, one row per company, busiest first.
create or replace function public.admin_offer_missing_groups()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.is_super_admin(), false) then raise exception 'Only super admins can do this' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.students desc, x.latest desc) from (
      select min(y.company) as company, sum(y.students)::integer as students, max(y.latest) as latest,
             jsonb_agg(jsonb_build_object('category', y.category, 'students', y.students) order by y.students desc, y.category) as categories
      from (
        select c.company_key, c.category, min(c.company) as company, count(*)::integer as students, max(c.created_at) as latest
        from public.offer_claims c
        where c.status = 'verified'
          and not exists (select 1 from public.account_bans b where b.user_id = c.user_id and b.lifted_at is null)
          and not exists (select 1 from public.offer_groups g where g.active and g.company_key = c.company_key
                            and g.category in (c.category, 'all') and (g.city_key is null or g.city_key = c.city_key))
        group by c.company_key, c.category
      ) y
      group by y.company_key
    ) x), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_offer_missing_groups() from public, anon;
grant execute on function public.admin_offer_missing_groups() to authenticated;

commit;
