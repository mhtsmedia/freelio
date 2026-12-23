/* Tester varsel om nye oppdrag uten Supabase og uten å sende noe til noen.
   Databasen er en ekte Postgres i minnet (PGlite). SQL-filene og funksjonen «varsle» kjøres som de er,
   og alle kall ut (Resend, push-tjenester, databasen) stoppes og fanges opp her.

   Kjør:  npm install --no-save --prefix <en tom mappe> @electric-sql/pglite@0.3
          node tools/test-oppdragsvarsel.mjs <samme mappe>                                             */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = path.resolve(process.argv[2] || root, 'node_modules/@electric-sql/pglite/dist');
const { PGlite } = await import(pathToFileURL(path.join(mod, 'index.js')));
const { pgcrypto } = await import(pathToFileURL(path.join(mod, 'contrib/pgcrypto.js')));
const sql = (f) => fs.readFileSync(path.join(root, 'database', f), 'utf8').replace(/create extension if not exists pg_net;/g, '');

let feil = 0;
const ok = (navn, sant, info = '') => { if (!sant) feil++; console.log(`${sant ? 'OK  ' : 'FEIL'} ${navn}${sant ? '' : ' ' + JSON.stringify(info)}`); };

/* ---------- det Supabase har fra før ---------- */
const pg = new PGlite({ extensions: { pgcrypto } });
await pg.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema net;
  create table auth.users (id uuid primary key, email text, phone text, email_confirmed_at timestamptz, banned_until timestamptz,
    raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
  create table net.calls (body jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $$ insert into net.calls values (body); select 1::bigint $$;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
for (const f of ['oppsett.sql', 'oppdatering.sql', 'oppdragsvarsel.sql', 'oppdragsvarsel.sql', 'oppsett.sql']) {
  try { await pg.exec(sql(f)); ok(`${f} kjører`, true); } catch (e) { ok(`${f} kjører`, false, e.message); process.exit(1); }
}

/* ---------- testbrukere (finnes bare her) ---------- */
const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const navn = { kunde: U(1), oslo: U(2), bergen: U(3), dobbel: U(4), bareMail: U(5), barePush: U(6), ubekreftet: U(7), stengt: U(8), feilFag: U(9), alltAv: U(10) };
for (const [n, id] of Object.entries(navn)) {
  await pg.query('insert into auth.users (id, email, email_confirmed_at, banned_until) values ($1, $2, $3, $4)', [id, `${n.toLowerCase()}@test.invalid`, n === 'ubekreftet' ? null : new Date(), n === 'stengt' ? '2999-01-01' : null]);
}
const som = async (uid, q, p = [], rolle = 'authenticated') => pg.transaction(async (tx) => {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid }) : '']);
  await tx.exec(`set local role ${rolle}`);
  return tx.query(q, p);
});
const nekt = async (navn, f) => { try { const r = await f(); ok(navn, false, r.rows || r.affectedRows); } catch (e) { ok(navn, true); return e; } };
const OSLO = ['Oslo', 59.91, 10.75], BERGEN = ['Bergen', 60.39, 5.32];
const lag = (uid, cat, sted, km, email = true, push = true) => som(uid, 'insert into public.job_alerts (cat, place, lat, lng, km, email, push) values ($1, $2, $3, $4, $5, $6, $7)', [cat, ...(sted || ['', null, null]), sted ? km : null, email, push]);
await lag(navn.oslo, 'bryllup', OSLO, 25);
await lag(navn.bergen, 'bryllup', BERGEN, 100);
await lag(navn.dobbel, 'bryllup', OSLO, 50); await lag(navn.dobbel, 'alle', null, null); await lag(navn.dobbel, 'alle', OSLO, 10);
await lag(navn.bareMail, 'alle', null, null, true, false);
await lag(navn.barePush, 'alle', null, null, false, true);
await lag(navn.ubekreftet, 'alle', null, null, true, false);
await lag(navn.stengt, 'alle', null, null);
await lag(navn.feilFag, 'drone', OSLO, 50);
await lag(navn.alltAv, 'alle', null, null, false, false);
await lag(navn.kunde, 'alle', null, null);

/* ---------- tilgang ---------- */
ok('Du ser bare dine egne varsler', (await som(navn.oslo, 'select user_id from public.job_alerts')).rows.every((r) => r.user_id === navn.oslo));
ok('Du kan ikke endre andres', (await som(navn.oslo, 'update public.job_alerts set push = false where user_id = $1', [navn.bergen])).affectedRows === 0);
ok('Du kan ikke slette andres', (await som(navn.oslo, 'delete from public.job_alerts where user_id = $1', [navn.bergen])).affectedRows === 0);
await nekt('Du kan ikke lage varsel for andre', () => som(navn.oslo, 'insert into public.job_alerts (user_id, cat) values ($1, $2)', [navn.bergen, 'alle']));
await nekt('Eieren kan ikke byttes', () => som(navn.oslo, 'update public.job_alerts set user_id = $1', [navn.bergen]));
await nekt('Uinnlogget får ikke lese varsler', () => som(null, 'select * from public.job_alerts', [], 'anon'));
await nekt('Uinnlogget får ikke hente mottakere', () => som(null, 'select * from public.job_alert_targets($1)', [U(50)], 'anon'));
await nekt('Innlogget får ikke hente mottakere', () => som(navn.oslo, 'select * from public.job_alert_targets($1)', [U(50)]));
await nekt('Innlogget får ikke lese avmeldingskoder', () => som(navn.oslo, 'select * from public.alert_unsubscribe'));
await nekt('Avstand uten posisjon stoppes', () => som(navn.oslo, `insert into public.job_alerts (cat, place, km) values ('alle', 'Oslo', 10)`));
await nekt('Samme varsel to ganger stoppes', () => lag(navn.oslo, 'bryllup', ['oslo', 59.91, 10.75], 25));
await som(navn.feilFag, `insert into public.job_alerts (cat, place, lat, lng, km) select 'drone', 'Sted ' || i, 60, 10, 5 from generate_series(1, 9) i`);
ok('Høyst 10 varsler', /høyst 10/.test((await nekt('Det ellevte varselet stoppes', () => lag(navn.feilFag, 'alle', null, null)))?.message || ''));

/* ---------- alle kall ut fanges opp ---------- */
const env = { SUPABASE_URL: 'https://db.test.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test' };
const b64 = (b) => Buffer.from(b).toString('base64url');
const nokkel = async (alg) => crypto.subtle.generateKey({ name: alg, namedCurve: 'P-256' }, true, alg === 'ECDH' ? ['deriveBits'] : ['sign']);
const vapid = await nokkel('ECDSA'), ua = await nokkel('ECDH');
env.VAPID_PUBLIC_KEY = b64(await crypto.subtle.exportKey('raw', vapid.publicKey));
env.VAPID_PRIVATE_KEY = (await crypto.subtle.exportKey('jwk', vapid.privateKey)).d;
for (const [n, id] of Object.entries(navn)) await pg.query('insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)',
  [id, `https://fcm.googleapis.com/${n}`, b64(await crypto.subtle.exportKey('raw', ua.publicKey)), b64(crypto.getRandomValues(new Uint8Array(16)))]);
let mails = [], pushes = [], resendNede = false;
const J = (x, status = 200) => new Response(x === undefined ? '' : JSON.stringify(x), { status });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url), body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
  if (u.host === 'api.resend.com') { if (resendNede) return J({ message: 'nede' }, 500); mails.push(...body); return J({ data: body.map((_, i) => ({ id: 'm' + i })) }); }
  if (u.host === 'fcm.googleapis.com') { pushes.push(u.pathname.slice(1)); return new Response('', { status: 201 }); }
  if (u.host !== 'db.test.invalid') throw new Error('Uventet kall til ' + u.host);
  const t = u.pathname.replace('/rest/v1/', ''), q = u.searchParams;
  const kall = (s, p) => som(null, s, p, 'service_role').then((r) => r.rows);
  if (t === 'rpc/job_alert_targets') return J(await kall('select * from public.job_alert_targets($1)', [body.p_job]));
  if (t === 'rpc/job_alert_unsubscribe') return J((await kall('select public.job_alert_unsubscribe($1) as ok', [body.p_token]))[0].ok);
  if (t === 'push_log') { try { await kall('insert into public.push_log (kind, ref) values ($1, $2)', [body.kind, body.ref]); return J(undefined, 201); } catch (e) { return J({}, e.code === '23505' ? 409 : 500); } }
  if (t === 'jobs') return J(await kall('select id, status, data, created_at from public.jobs where id = $1', [q.get('id').slice(3)]));
  if (t === 'push_subscriptions') return J(await kall('select id, endpoint, p256dh, auth from public.push_subscriptions where user_id = any($1::uuid[])', [q.get('user_id').slice(4, -1).split(',')]));
  throw new Error('Uventet tabell: ' + t);
};
globalThis.Deno = { env: { get: (k) => env[k] } };
const tmp = path.join(os.tmpdir(), `varsle-${process.pid}.mjs`);
fs.copyFileSync(path.join(root, 'supabase/functions/varsle/index.ts'), tmp);
const { handle } = await import(pathToFileURL(tmp)).finally(() => fs.rmSync(tmp));
const post = async (body, q = '') => { const r = await handle(new Request('https://db.test.invalid/functions/v1/varsle' + q, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; };
// Legger ut et testoppdrag som kunden, og sender det databasen ber om videre til funksjonen
const oppdrag = async (data) => {
  mails = []; pushes = []; await pg.exec('delete from net.calls');
  const id = crypto.randomUUID();
  await som(navn.kunde, 'insert into public.jobs (id, owner_id, data) values ($1, $2, $3)', [id, navn.kunde, { title: 'Testoppdrag', budget: 9000, date: 'Fleksibel', cat: 'bryllup', area: 'Bærum', ...data }]);
  const calls = (await pg.query('select body from net.calls')).rows.map((r) => r.body);
  return { id, calls, svar: calls.length ? (await post(calls[0])).body : null };
};
const til = () => mails.map((m) => m.to[0].split('@')[0]).sort().join(), enh = () => [...pushes].sort().join();

/* ---------- testoppdraget ---------- */
let o = await oppdrag({ lat: 59.89, lng: 10.52 });
ok('Uten RESEND_API_KEY sendes ingen e-post, men push går', mails.length === 0 && o.svar.mailed === 0 && pushes.length === 3, [o.svar, pushes]);
env.RESEND_API_KEY = 're_test';
o = await oppdrag({ title: 'Bryllup <b>i</b> Bærum', lat: 59.89, lng: 10.52 });
ok('Databasen kaller funksjonen én gang', o.calls.length === 1 && o.calls[0].type === 'job' && o.calls[0].id === o.id, o.calls);
ok('E-post går bare til riktige mottakere, én hver', til() === 'baremail,dobbel,oslo', til());
ok('Push går bare til riktige mottakere, ett hver', enh() === 'barePush,dobbel,oslo', enh());
ok('Oppdragsgiveren får ikke varsel', !til().includes('kunde') && !pushes.includes('kunde'));
ok('Samme oppdrag varsles ikke igjen', (await post({ type: 'job', id: o.id })).body.skipped === 'allerede varslet' && mails.length === 3 && pushes.length === 3);
const kode = (m) => m.text.match(/avmeld\?k=([0-9a-f-]{36})/)?.[1];
ok('Alle e-poster har avmeldingslenke', mails.every((m) => kode(m) && m.html.includes('avmeld?k=' + kode(m)) && m.headers['List-Unsubscribe'].includes('avmeld=' + kode(m)) && m.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click'));
ok('Hver mottaker har sin egen kode', new Set(mails.map(kode)).size === 3);
ok('Tekst fra oppdraget kan ikke bli HTML', mails.every((m) => !m.html.includes('<b>i</b>') && m.html.includes('&lt;b&gt;')));
if (process.argv[3]) fs.writeFileSync(process.argv[3], mails[0].html);
const [m1, m2] = [mails.find((m) => m.to[0].startsWith('dobbel')), mails.find((m) => m.to[0].startsWith('oslo'))];

o = await oppdrag({ area: 'Bergen', lat: 60.39, lng: 5.32 });
ok('Oppdrag i Bergen går til Bergen, ikke Oslo', til() === 'baremail,bergen,dobbel', til());
o = await oppdrag({ area: 'Grünerløkka, Oslo' });
ok('Uten posisjon sammenlignes stedsnavnet', til() === 'baremail,dobbel,oslo', til());
o = await oppdrag({ area: 'Oslofjorden', lat: 'tull', lng: null });
ok('Ugyldig posisjon og lignende navn gir ikke treff', til() === 'baremail,dobbel', til());
resendNede = true; o = await oppdrag({ lat: 59.89, lng: 10.52 }); resendNede = false;
ok('Push går selv om Resend er nede', o.svar.mailed === 0 && pushes.length === 3, o.svar);
o = await oppdrag({ lat: 59.89, lng: 10.52 }); await pg.query(`update public.jobs set created_at = now() - interval '1 hour' where id = $1`, [o.id]); await pg.exec('delete from public.push_log');
ok('Gamle oppdrag varsles ikke', (await post({ type: 'job', id: o.id })).body.skipped === 'ikke ny');

/* ---------- avmelding ---------- */
const g = await handle(new Request(`https://db.test.invalid/functions/v1/varsle?avmeld=${kode(m1)}`));
await oppdrag({ lat: 59.89, lng: 10.52 });
ok('Å åpne lenken melder ingen av, men viser siden', g.status === 302 && g.headers.get('Location') === `https://freelio.no/avmeld?k=${kode(m1)}` && til().includes('dobbel'));
ok('Avmelding i e-postprogrammet svarer 200', (await post('List-Unsubscribe=One-Click', `?avmeld=${kode(m1)}`)).status === 200);
ok('Avmelding fra siden virker', (await post({ type: 'avmeld', id: kode(m2) })).body.ok === true);
ok('Ukjent kode gir ok: false', (await post({ type: 'avmeld', id: crypto.randomUUID() })).body.ok === false);
await oppdrag({ lat: 59.89, lng: 10.52 });
ok('Avmeldte får ikke e-post, men fortsatt push', til() === 'baremail' && enh() === 'barePush,dobbel,oslo', [til(), enh()]);

/* ---------- sletting og sikkerhetssjekk ---------- */
await pg.query('delete from auth.users where id = $1', [navn.dobbel]);
ok('Varslene slettes med kontoen', (await pg.query('select 1 from public.job_alerts where user_id = $1 union all select 1 from public.alert_unsubscribe where user_id = $1', [navn.dobbel])).rows.length === 0);
const sjekk = (await pg.query(sql('sjekk-sikkerhet.sql'))).rows.filter((r) => /job_alert|alert_unsub|oppdragsvarsel/.test(r.sjekk));
ok('sjekk-sikkerhet.sql er OK for varslene', sjekk.length > 0 && sjekk.every((r) => r.status === 'OK'), sjekk);
console.log(feil ? `\n${feil} feil` : '\nAlt er OK. Ingenting ble sendt.');
process.exit(feil ? 1 : 0);
