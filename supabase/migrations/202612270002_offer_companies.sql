-- Offer groups: companies students add themselves, approved or merged by the team. 27 Dec 2026.
--
--   1. offer_companies                 names the team approved; with companies that have a group, they join the dropdown
--   2. offer_company_list()            those names, for the signed-in student's and the admin's dropdown
--   3. admin_offer_company_merge()     move every student from one company to another (a typo or an old name)
--   4. admin_offer_company_approve()   keep a new company, with its spelling corrected if need be
--
-- A student who adds a company is not held back: their letter is checked as usual.
-- Needs 202610310001_offer_groups.sql and 202612270001_offer_group_mails.sql first.
--
-- Reversible: yes. To undo, run:
--   drop function if exists public.offer_company_list(), public.admin_offer_company_merge(text, text),
--     public.admin_offer_company_approve(text, text);
--   drop table if exists public.offer_companies;
-- Students a merge already moved stay moved.
begin;

set local lock_timeout = '3s';

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'offer_claims' and column_name = 'group_notified_at') then
    raise exception 'offer companies: run 202612270001_offer_group_mails.sql first';
  end if;
end;
$$;

create table if not exists public.offer_companies (
  company_key text primary key check (company_key <> ''),
  name        text not null check (length(btrim(name)) between 2 and 80),
  created_by  uuid,
  created_at  timestamptz not null default now()
);
alter table public.offer_companies enable row level security;
revoke all on public.offer_companies from anon, authenticated;

create or replace function public.offer_company_list()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(x.name order by x.name), '[]'::jsonb)
  from (
    select distinct on (y.company_key) y.name
    from (
      select company_key, name, 0 as rank from public.offer_companies
      union all
      select company_key, company, 1 from public.offer_groups where active and company_key is not null
    ) y
    order by y.company_key, y.rank, y.name
  ) x;
$$;

-- Moved students are mailed when the company they land in has a group. Returns how many claims moved.
create or replace function public.admin_offer_company_merge(p_from text, p_to text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_from text := public.offer_company_key(p_from);
  v_to text := public.offer_company_key(p_to);
  v_moved integer;
begin
  if not coalesce(public.is_super_admin(), false) then raise exception 'Only super admins can do this' using errcode = '42501'; end if;
  if coalesce(v_from, '') = '' or coalesce(v_to, '') = '' or length(btrim(p_to)) not between 2 and 80 then
    raise exception 'Give both company names';
  end if;
  if to_regclass('public.placements') is not null then
    execute 'update public.placements p set company = $1 from public.offer_claims c where c.placement_id = p.id and c.company_key = $2'
      using btrim(p_to), v_from;
  end if;
  update public.offer_claims
     set company = btrim(p_to),
         group_notified_at = case when v_from = v_to then group_notified_at end,
         group_mail_tries = case when v_from = v_to then group_mail_tries else 0 end
   where company_key = v_from;
  get diagnostics v_moved = row_count;
  if v_from <> v_to then delete from public.offer_companies where company_key = v_from; end if;
  return v_moved;
end;
$$;

create or replace function public.admin_offer_company_approve(p_company text, p_name text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.admin_offer_company_merge(p_company, p_name); -- checks the caller, and applies a corrected spelling
  insert into public.offer_companies (company_key, name, created_by)
  values (public.offer_company_key(p_name), btrim(p_name), auth.uid())
  on conflict (company_key) do update set name = excluded.name;
end;
$$;

revoke all on function public.offer_company_list(), public.admin_offer_company_merge(text, text),
  public.admin_offer_company_approve(text, text) from public, anon;
grant execute on function public.offer_company_list(), public.admin_offer_company_merge(text, text),
  public.admin_offer_company_approve(text, text) to authenticated;

commit;
