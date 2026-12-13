-- Operator page passcode. flux_operator_stats() now also needs a passcode,
-- checked here in the database (a static page cannot keep a secret). The
-- passcode is stored only as a bcrypt hash. Five wrong tries lock the page
-- for 15 minutes.
--
-- Set or change the passcode from the SQL Editor (it is not set by this file):
--   insert into public.flux_operator_lock (id, passcode_hash)
--   values (1, extensions.crypt('YOUR-PASSCODE', extensions.gen_salt('bf', 10)))
--   on conflict (id) do update
--     set passcode_hash = excluded.passcode_hash, fails = 0, locked_until = null;

create table if not exists public.flux_operator_lock (
  id int primary key check (id = 1),
  passcode_hash text not null,
  fails int not null default 0,
  locked_until timestamptz
);
alter table public.flux_operator_lock enable row level security;
-- No policies: only the security-definer function below reads or writes it.
revoke all on public.flux_operator_lock from anon, authenticated;

drop function if exists public.flux_operator_stats();

create or replace function public.flux_operator_stats(p_passcode text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, auth
as $$
declare
  owner_uid constant uuid := 'eabe2b1f-e428-4181-8530-8e5366eb3975';
  lk public.flux_operator_lock%rowtype;
begin
  if auth.uid() is distinct from owner_uid then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if public.flux_user_has_mfa(owner_uid) and not public.flux_session_has_recent_mfa(43200) then
    raise exception 'owner_mfa_required' using errcode = '42501';
  end if;

  -- Wrong tries are returned, not raised, so the counter below is kept.
  select * into lk from public.flux_operator_lock where id = 1 for update;
  if not found then
    return jsonb_build_object('error', 'passcode_not_set');
  end if;
  if lk.locked_until is not null and lk.locked_until > now() then
    return jsonb_build_object('error', 'passcode_locked', 'locked_until', lk.locked_until);
  end if;
  if p_passcode is null or extensions.crypt(p_passcode, lk.passcode_hash) <> lk.passcode_hash then
    if lk.fails + 1 >= 5 then
      update public.flux_operator_lock set fails = 0, locked_until = now() + interval '15 minutes' where id = 1;
      return jsonb_build_object('error', 'passcode_locked', 'locked_until', now() + interval '15 minutes');
    end if;
    update public.flux_operator_lock set fails = lk.fails + 1 where id = 1;
    return jsonb_build_object('error', 'passcode_wrong', 'tries_left', 5 - (lk.fails + 1));
  end if;
  if lk.fails <> 0 or lk.locked_until is not null then
    update public.flux_operator_lock set fails = 0, locked_until = null where id = 1;
  end if;

  return jsonb_build_object(
    'generated_at', now(),
    'kpis', jsonb_build_object(
      'users',            (select count(*) from auth.users),
      'new_7d',           (select count(*) from auth.users where created_at > now() - interval '7 days'),
      'new_prev_7d',      (select count(*) from auth.users where created_at between now() - interval '14 days' and now() - interval '7 days'),
      'active_7d',        (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
      'active_30d',       (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
      'trialing',         (select count(*) from subscriptions where status = 'trialing'),
      'paid',             (select count(*) from subscriptions where status = 'active' and coalesce(plan, 'free') <> 'free'),
      'errors_7d',        (select count(*) from error_logs where created_at > now() - interval '7 days'),
      'errors_prev_7d',   (select count(*) from error_logs where created_at between now() - interval '14 days' and now() - interval '7 days'),
      'uptime_24h_pct',   (select round(100.0 * avg(ok::int), 2) from flux_uptime_checks where checked_at > now() - interval '24 hours'),
      'avg_ms_24h',       (select round(avg(ms)) from flux_uptime_checks where checked_at > now() - interval '24 hours'),
      'reported_users',   (select count(*) from flux_reported_users),
      'active_bans',      (select count(*) from flux_bans where active and (expires_at is null or expires_at > now())),
      'failed_logins_7d', (select count(*) from flux_failed_logins where created_at > now() - interval '7 days')
    ),
    'signups_weekly', (
      select coalesce(jsonb_agg(jsonb_build_object('week', to_char(w, 'YYYY-MM-DD'), 'signups',
        (select count(*) from auth.users u where u.created_at >= w and u.created_at < w + interval '7 days')) order by w), '[]'::jsonb)
      from generate_series(date_trunc('week', now() - interval '25 weeks'), date_trunc('week', now()), interval '7 days') w
    ),
    'uptime_daily', (
      select coalesce(jsonb_agg(r order by r->>'day'), '[]'::jsonb) from (
        select jsonb_build_object('day', to_char(date_trunc('day', checked_at), 'YYYY-MM-DD'),
          'ok_pct', round(100.0 * avg(ok::int), 2), 'avg_ms', round(avg(ms)), 'checks', count(*)) r
        from flux_uptime_checks
        where checked_at > date_trunc('day', now()) - interval '13 days'
        group by date_trunc('day', checked_at)
      ) t
    ),
    'errors_top', (
      select coalesce(jsonb_agg(r), '[]'::jsonb) from (
        select jsonb_build_object('message', m, 'hits', count(*), 'users', count(distinct user_id), 'last_seen', max(created_at)) r
        from (select left(regexp_replace(message, '\s+', ' ', 'g'), 140) m, user_id, created_at
              from error_logs where created_at > now() - interval '7 days') e
        group by m order by count(*) desc limit 10
      ) t
    ),
    'schools', (
      select coalesce(jsonb_agg(jsonb_build_object('school', school, 'students', n) order by n desc), '[]'::jsonb) from (
        select case
                 when lower(trim(coalesce(school_slug, school, ''))) in ('iae', 'ia east', 'international academy east') then 'International Academy East'
                 when lower(trim(coalesce(school_slug, school, ''))) in ('ths', 'troy high school') then 'Troy High School'
                 when trim(coalesce(school_slug, school, '')) = '' then 'Not set'
                 else trim(coalesce(school_slug, school))
               end school, count(*) n
        from user_roles group by 1
      ) s
    )
  );
end;
$$;

revoke all on function public.flux_operator_stats(text) from public, anon;
grant execute on function public.flux_operator_stats(text) to authenticated;
