-- Maks budsjett er valgfritt på oppdrag. Kunden kan velge «Vet ikke», og da lagres oppdraget uten budsjett.
-- Et budsjett som er fylt ut, må fortsatt være et tall mellom 1 og 1 000 000 kr. Ellers er grensene de samme som før.
alter table public.jobs drop constraint if exists jobs_grenser;
alter table public.jobs add constraint jobs_grenser check (
  demo or (
    octet_length(data::text) <= 16384
    and char_length(coalesce(data ->> 'title', '')) <= 80
    and char_length(coalesce(data ->> 'desc', '')) <= 3000
    and char_length(coalesce(data ->> 'date', '')) <= 40
    and char_length(coalesce(data ->> 'area', '')) <= 60
    and char_length(coalesce(data ->> 'scope', '')) <= 120
    and char_length(coalesce(data ->> 'delivery', '')) <= 200
    and (case jsonb_typeof(coalesce(data -> 'budget', 'null'::jsonb))
      when 'number' then (data ->> 'budget')::numeric between 1 and 1000000
      when 'null' then true
      else false end)
  )
) not valid;
