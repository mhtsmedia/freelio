-- ============================================================
-- Opprydding i databasen, desember 2026
-- Kjør i Supabase: SQL Editor -> New query -> lim inn -> Run. Kan kjøres flere ganger. Sletter ingen data.
-- Samme innhold ligger sist i oppsett.sql og oppdatering.sql, og i supabase/migrations/.
-- Kjøres sist: de andre filene legger inn de gamle utgavene av reglene.
-- ============================================================

-- 1. Nye brukere uten e-post (telefon) får navnet «Ny bruker», og navnet fra Google brukes når det finnes.
--    Den eldre utgaven ga et tomt navn til alle som registrerte seg med bare telefon.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Ny bruker'), 60))
  on conflict (id) do nothing;
  return new;
end $$;

-- 2. Raskere tilgangsregler. Databasen slår opp hvem du er én gang per spørring, ikke én gang per rad.
--    Hvem som får se og endre hva, er nøyaktig det samme som før.
alter policy "feil send" on public.bug_reports
  with check (status = 'ny' and (user_id is null or user_id = (select auth.uid())));
alter policy "frilansere les" on public.freelancers
  using (published or user_id = (select auth.uid()));
alter policy "frilansere lag egen" on public.freelancers
  with check (user_id = (select auth.uid()) and id = (select auth.uid())::text and not demo);
alter policy "frilansere endre egen" on public.freelancers
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and id = (select auth.uid())::text and not demo);
alter policy "frilansere slett egen" on public.freelancers
  using (user_id = (select auth.uid()));
alter policy "oppdragsvarsel les" on public.job_alerts
  using (user_id = (select auth.uid()));
alter policy "oppdragsvarsel lag" on public.job_alerts
  with check (user_id = (select auth.uid()));
alter policy "oppdragsvarsel endre" on public.job_alerts
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
alter policy "oppdragsvarsel slett" on public.job_alerts
  using (user_id = (select auth.uid()));
alter policy "oppdrag lag" on public.jobs
  with check (owner_id = (select auth.uid()) and not demo);
alter policy "oppdrag endre" on public.jobs
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and not demo);
alter policy "oppdrag slett" on public.jobs
  using (owner_id = (select auth.uid()));
alter policy "meldinger les" on public.messages
  using (customer_id = (select auth.uid()) or freelancer_id in (select public.my_freelancer_ids()));
alter policy "meldinger send" on public.messages
  with check ((customer_id = (select auth.uid()) and (sender in ('customer', 'system') or (sender = 'freelancer' and public.is_demo_freelancer(freelancer_id))))
    or (freelancer_id in (select public.my_freelancer_ids()) and sender in ('freelancer', 'system') and public.can_message(customer_id, freelancer_id)));
alter policy "bestillinger les" on public.orders
  using (customer_id = (select auth.uid()) or freelancer_id in (select public.my_freelancer_ids()));
alter policy "bestillinger lag" on public.orders
  with check (customer_id = (select auth.uid()) and status = 'paid' and not (freelancer_id in (select public.my_freelancer_ids())));
alter policy "bestillinger endre" on public.orders
  using (customer_id = (select auth.uid()) or freelancer_id in (select public.my_freelancer_ids()))
  with check (customer_id = (select auth.uid()) or freelancer_id in (select public.my_freelancer_ids()));
alter policy "kommentarer skriv" on public.post_comments
  with check (user_id = (select auth.uid()));
alter policy "kommentarer slett" on public.post_comments
  using (user_id = (select auth.uid()) or post_id in (select posts.id from public.posts where posts.freelancer_id in (select public.my_freelancer_ids())));
alter policy "liker lag" on public.post_likes
  with check (user_id = (select auth.uid()));
alter policy "liker fjern" on public.post_likes
  using (user_id = (select auth.uid()));
alter policy "profiler les" on public.profiles
  using (id = (select auth.uid()) or public.is_my_customer(id));
alter policy "profiler endre egen" on public.profiles
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
alter policy "push les" on public.push_subscriptions
  using (user_id = (select auth.uid()));
alter policy "push slett" on public.push_subscriptions
  using (user_id = (select auth.uid()));
alter policy "omtaler skriv" on public.reviews
  with check (author_id = (select auth.uid()) and exists (select 1 from public.orders o
    where o.id = reviews.order_id and o.customer_id = (select auth.uid()) and o.status = 'approved' and o.freelancer_id = reviews.freelancer_id));
alter policy "lagrede egne" on public.saved
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
alter policy "mapper egne" on public.saved_folders
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 3. Rettigheter som ikke brukes, fjernes. Tilgangsreglene stoppet dem allerede, så nettsiden merker ingen forskjell.
--    Uinnloggede kan fortsatt lese frilansere, oppdrag, omtaler og innlegg, og sende inn feil og meldinger.
revoke insert, update, delete, truncate, references, trigger
  on public.freelancers, public.jobs, public.reviews, public.posts, public.post_likes, public.post_comments from anon;
revoke truncate, references, trigger
  on public.profiles, public.freelancers, public.jobs, public.offers, public.orders, public.messages, public.reviews, public.saved,
     public.saved_folders, public.posts, public.post_likes, public.post_comments, public.push_subscriptions from authenticated;
-- Kjøres bare av databasen selv når noen lagrer et varsel
revoke all on function public.job_alerts_max() from public, anon, authenticated;

-- 4. Indeks til koblingen fra lagrede frilansere til frilanseren
create index if not exists saved_freelancer_idx on public.saved (freelancer_id);

-- 5. Kontaktskjemaet på hjelpesiden får sin egen type, så det ikke ser ut som en feilmelding
alter table public.bug_reports drop constraint if exists bug_reports_kind_check;
alter table public.bug_reports add constraint bug_reports_kind_check check (kind in ('liten', 'virker-ikke', 'stopper', 'bilde', 'kontakt'));
