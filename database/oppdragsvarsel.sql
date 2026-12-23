-- ============================================================
-- Varsel til frilansere om nye oppdrag (e-post og push)
-- Krever database/push.sql. Legg inn den nye versjonen av funksjonen «varsle» først
-- (supabase/functions/varsle/index.ts). Kjør denne én gang i SQL Editor. Den kan kjøres flere ganger.
-- ============================================================

-- Varslene brukerne har lagret. Hver rad er ett fagfelt («alle» = alle fagfelt) og ett område.
-- Området er enten hele landet (place, lat, lng og km er tomme), eller km fra et sted.
create table if not exists public.job_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  cat text not null default 'alle' check (cat ~ '^[a-z-]{2,30}$'),
  place text not null default '' check (char_length(place) <= 60),
  lat double precision,
  lng double precision,
  km integer,
  email boolean not null default true,
  push boolean not null default true,
  created_at timestamptz not null default now(),
  constraint job_alerts_omraade check (
    (place = '' and lat is null and lng is null and km is null)
    or (place <> '' and lat is not null and lng is not null and km is not null
      and km between 1 and 500 and lat between 57 and 82 and lng between -10 and 36))
);
-- Samme varsel kan ikke lagres to ganger. Indeksen brukes også til å finne varslene til en bruker.
create unique index if not exists job_alerts_unik on public.job_alerts (user_id, cat, lower(place), coalesce(km, 0));
alter table public.job_alerts enable row level security;

-- Du ser, lager, endrer og sletter bare dine egne
drop policy if exists "oppdragsvarsel les" on public.job_alerts;
create policy "oppdragsvarsel les" on public.job_alerts for select to authenticated using (user_id = auth.uid());
drop policy if exists "oppdragsvarsel lag" on public.job_alerts;
create policy "oppdragsvarsel lag" on public.job_alerts for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "oppdragsvarsel endre" on public.job_alerts;
create policy "oppdragsvarsel endre" on public.job_alerts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "oppdragsvarsel slett" on public.job_alerts;
create policy "oppdragsvarsel slett" on public.job_alerts for delete to authenticated using (user_id = auth.uid());

-- Eier og tidspunkt settes av databasen. Etterpå kan bare e-post og push slås av og på.
revoke all on public.job_alerts from anon, authenticated;
grant select, delete on public.job_alerts to authenticated;
grant insert (cat, place, lat, lng, km, email, push) on public.job_alerts to authenticated;
grant update (email, push) on public.job_alerts to authenticated;

-- Høyst 10 varsler per bruker
create or replace function public.job_alerts_max()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.job_alerts where user_id = new.user_id) >= 10 then
    raise exception 'Du kan ha høyst 10 varsler. Slett et av dem først.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists job_alerts_max on public.job_alerts;
create trigger job_alerts_max before insert on public.job_alerts for each row execute function public.job_alerts_max();

-- Koden i avmeldingslenken, én per bruker. Bare funksjonen «varsle» (service role) bruker tabellen.
create table if not exists public.alert_unsubscribe (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token uuid not null unique default gen_random_uuid()
);
alter table public.alert_unsubscribe enable row level security;
revoke all on public.alert_unsubscribe from anon, authenticated;

-- Hvem som skal ha varsel om et oppdrag. Hver person får én rad, også når flere av varslene passer,
-- og den som la ut oppdraget er aldri med. email er tom når personen ikke vil ha e-post, ikke har
-- bekreftet adressen eller er stengt ute. Har oppdraget ingen posisjon, sammenlignes stedsnavnene.
create or replace function public.job_alert_targets(p_job uuid)
returns table (user_id uuid, push boolean, email text, token uuid)
language plpgsql security definer set search_path = public, auth as $$
#variable_conflict use_column
declare
  j record;
begin
  select o.owner_id, o.data ->> 'cat' as cat,
      ' ' || lower(regexp_replace(coalesce(o.data ->> 'area', ''), '[\s,./;:()-]+', ' ', 'g')) || ' ' as area,
      case when jsonb_typeof(o.data -> 'lat') = 'number' then (o.data ->> 'lat')::double precision end as lat,
      case when jsonb_typeof(o.data -> 'lng') = 'number' then (o.data ->> 'lng')::double precision end as lng
    into j from public.jobs o
    where o.id = p_job and o.status = 'open' and not o.demo and o.owner_id is not null;
  if not found then return; end if;

  return query
  with treff as (
    select a.user_id, bool_or(a.push) as push, bool_or(a.email) as email
    from public.job_alerts a
    where a.user_id <> j.owner_id
      and (a.cat = 'alle' or a.cat = j.cat)
      and (a.km is null
        or case when j.lat is null or j.lng is null
          then strpos(j.area, ' ' || lower(regexp_replace(a.place, '[\s,./;:()-]+', ' ', 'g')) || ' ') > 0
          -- Avstand i luftlinje (haversine)
          else 12742 * asin(least(1, sqrt(
            power(sin(radians(j.lat - a.lat) / 2), 2)
            + cos(radians(a.lat)) * cos(radians(j.lat)) * power(sin(radians(j.lng - a.lng) / 2), 2)))) <= a.km
        end)
    group by a.user_id
  ), mottakere as (
    select t.user_id, t.push,
      case when t.email and u.email_confirmed_at is not null then nullif(u.email::text, '') end as email
    from treff t join auth.users u on u.id = t.user_id
    where (t.push or t.email) and (u.banned_until is null or u.banned_until < now())
  ), koder as (
    insert into public.alert_unsubscribe (user_id)
    select m.user_id from mottakere m where m.email is not null
    on conflict (user_id) do update set user_id = excluded.user_id
    returning alert_unsubscribe.user_id, alert_unsubscribe.token
  )
  select m.user_id, m.push, m.email, k.token
  from mottakere m left join koder k on k.user_id = m.user_id
  where m.push or m.email is not null;
end $$;
revoke all on function public.job_alert_targets(uuid) from public, anon, authenticated;
grant execute on function public.job_alert_targets(uuid) to service_role;

-- Avmelding fra lenken i e-posten: slår av e-post på alle varslene til personen. Push røres ikke.
create or replace function public.job_alert_unsubscribe(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
begin
  select user_id into uid from public.alert_unsubscribe where token = p_token;
  if uid is null then return false; end if;
  update public.job_alerts set email = false where user_id = uid and email;
  return true;
end $$;
revoke all on function public.job_alert_unsubscribe(uuid) from public, anon, authenticated;
grant execute on function public.job_alert_unsubscribe(uuid) to service_role;

-- Databasen sier fra til funksjonen «varsle» når noen legger ut et oppdrag
drop trigger if exists jobs_push on public.jobs;
create trigger jobs_push after insert on public.jobs
  for each row when (not new.demo and new.status = 'open' and new.owner_id is not null)
  execute function public.push_notify('job');
