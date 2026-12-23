-- Samme som bad_name i database/sjekkliste.sql
create or replace function public.bad_name(t text)
returns boolean language sql immutable set search_path = public as $$
  with n as (select public.clean_name(t) as v)
  select
    (v ~ '[A-Za-z]' and v ~ '[Ͱ-ϿЀ-ԯ]')
    -- [li]: stopper også «FreeIio» med stor I i stedet for l, som ser nesten helt likt ut
    or regexp_replace(lower(v), '[^a-z0-9æøå]', '', 'g') ~ 'free[li]io'
    or regexp_replace(lower(v), '[^a-z0-9æøå]', '', 'g') in
       ('admin', 'administrator', 'moderator', 'support', 'kundeservice', 'kundestøtte', 'kundestotte', 'hjelp', 'system')
  from n
$$;
