/* Tester tilgangen til referansebilder på oppdrag, i en Postgres i minnet. Rører aldri den ekte databasen.

   Kjør:  npm install --no-save --prefix <en tom mappe> @electric-sql/pglite@0.6.4
          node tools/test-oppdragsbilder.mjs <samme mappe>                                             */
const { sql, nyDatabase } = await import('./testdatabase.mjs');

let feil = 0;
const ok = (navn, sant, info = '') => { if (!sant) feil++; console.log(`${sant ? 'OK  ' : 'FEIL'} ${navn}${sant ? '' : ' ' + JSON.stringify(info)}`); };

const pg = await nyDatabase();
await pg.exec(sql('database/oppsett.sql'));
// Supabase gir disse rettighetene fra før. Reglene bestemmer hvilke filer det gjelder.
await pg.exec('grant select, insert, update, delete on storage.objects to anon, authenticated');

/* ---------- testbrukere og oppdrag (finnes bare her) ---------- */
const U = (n) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
const kunde = U(1), annen = U(2), admin = U(3), jobb = U(11), nyJobb = U(12), full = U(13), bilde = (n) => U(20 + n);
for (const id of [kunde, annen, admin]) await pg.query('insert into auth.users (id, email) values ($1, $2)', [id, id.slice(-2) + '@test.invalid']);
await pg.query('insert into public.admins (user_id) values ($1)', [admin]);
await pg.query(`insert into public.jobs (id, owner_id, status, data) values ($1, $2, 'open', '{"title":"Test"}')`, [jobb, kunde]);

const som = async (uid, q, p = []) => pg.transaction(async (tx) => {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [uid ? JSON.stringify({ sub: uid }) : '']);
  await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`);
  return tx.query(q, p);
});
// Som i Supabase: eieren av filen er den som laster opp
const last = (uid, sti, eier = uid) => som(uid, `insert into storage.objects (bucket_id, name, owner) values ('oppdrag', $1, $2)`, [sti, eier]);
const ser = async (uid, sti) => (await som(uid, `select 1 from storage.objects where bucket_id = 'oppdrag' and name = $1`, [sti])).rows.length === 1;
const slett = async (uid, sti) => (await som(uid, `delete from storage.objects where bucket_id = 'oppdrag' and name = $1`, [sti])).affectedRows;
const gaar = async (navn, f) => { try { await f(); ok(navn, true); } catch (e) { ok(navn, false, e.message); } };
const nekt = async (navn, f) => { try { await f(); ok(navn, false, 'slapp gjennom'); } catch (e) { ok(navn, /row-level security|permission denied/.test(e.message), e.message); } };

/* ---------- mappen ---------- */
const b = (await pg.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'oppdrag'`)).rows[0] || {};
ok('Mappen er privat', b.public === false, b);
ok('Høyst 5 MB per bilde', Number(b.file_size_limit) === 5242880, b);
ok('Bare WebP og JPEG', JSON.stringify((b.allowed_mime_types || []).slice().sort()) === '["image/jpeg","image/webp"]', b);

/* ---------- laste opp ---------- */
const sti = `${jobb}/${bilde(1)}`;
await gaar('Kunden kan laste opp til sitt eget oppdrag', () => last(kunde, sti));
await gaar('Kunden kan laste opp rett før oppdraget lagres', () => last(kunde, `${nyJobb}/${bilde(1)}`));
await nekt('Andre kan ikke laste opp til oppdraget', () => last(annen, `${jobb}/${bilde(2)}`));
await nekt('Uinnloggede kan ikke laste opp', () => last(null, `${jobb}/${bilde(2)}`));
for (const feilSti of [bilde(2), `${jobb}/`, `${jobb}/a/b`, `ikke-uuid/${bilde(2)}`, `${jobb}/../${bilde(2)}`, `${jobb}/side.html`]) await nekt(`Ugyldig sti stoppes: ${feilSti.replace(jobb, '<oppdrag>')}`, () => last(kunde, feilSti));
for (let i = 1; i <= 5; i++) await last(kunde, `${full}/${bilde(i)}`).catch((e) => ok(`Bilde ${i} av 5`, false, e.message));
await nekt('Bilde nummer 6 stoppes', () => last(kunde, `${full}/${bilde(6)}`));
await gaar('Samme bilde kan sendes på nytt når nettet falt ut', () => last(kunde, `${full}/${bilde(5)}`));

/* ---------- se ---------- */
ok('Kunden ser bildet', await ser(kunde, sti));
ok('Andre innloggede ser bildet', await ser(annen, sti));
ok('Uinnloggede ser ikke bildet', !(await ser(null, sti)));
ok('Et bilde uten oppdrag vises ikke for andre', !(await ser(annen, `${nyJobb}/${bilde(1)}`)));
// Noen har lagt en fil i mappen til et oppdrag som ikke fantes da
await pg.query(`insert into storage.objects (bucket_id, name, owner) values ('oppdrag', $1, $2)`, [`${jobb}/${bilde(9)}`, annen]);
ok('Bare bilder fra den som eier oppdraget, vises', !(await ser(kunde, `${jobb}/${bilde(9)}`)));

/* ---------- endre og slette ---------- */
ok('Ingen kan flytte eller endre et bilde', (await som(kunde, `update storage.objects set name = 'x' where bucket_id = 'oppdrag'`)).affectedRows === 0);
ok('Andre kan ikke slette bildet', (await slett(annen, sti)) === 0);
await pg.query('delete from public.jobs where id = $1', [jobb]);
ok('Når annonsen er slettet, ser andre ikke bildet lenger', !(await ser(annen, sti)));
ok('Kunden kan slette bildet etter at annonsen er borte', (await slett(kunde, sti)) === 1);
ok('Admin kan slette bilder fra andres annonser', (await slett(admin, `${nyJobb}/${bilde(1)}`)) === 1);

/* ---------- de andre mappene er som før ---------- */
await pg.query(`insert into storage.objects (bucket_id, name, owner) values ('vedlegg', $1, $2)`, [`${kunde}/x/${bilde(1)}`, kunde]);
ok('Admin får ikke tilgang til vedlegg i meldinger', (await som(admin, `select 1 from storage.objects where bucket_id = 'vedlegg'`)).rows.length === 0);

console.log(feil ? `\n${feil} feil.` : '\nAlt er OK. Den ekte databasen er ikke rørt.');
process.exit(feil ? 1 : 0);
