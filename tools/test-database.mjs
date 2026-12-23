/* Tester databasen uten Supabase, i en Postgres i minnet:
   1. Migrasjonene, oppsett.sql og oppdatering.sql virker, og gir samme regler, funksjoner, indekser og rettigheter
   2. Tilgangsreglene stopper det de skal (database/test-tilgang.sql)
   3. Alt sikkerhetssjekken leter etter, er på plass (database/sjekk-sikkerhet.sql)

   Kjør:  npm install --no-save --prefix <en tom mappe> @electric-sql/pglite@0.6.4
          node tools/test-database.mjs <samme mappe>                                             */
import fs from 'node:fs';
import path from 'node:path';
const { root, sql, nyDatabase } = await import('./testdatabase.mjs');

let feil = 0;
const ok = (navn, sant, info = '') => { if (!sant) feil++; console.log(`${sant ? 'OK  ' : 'FEIL'} ${navn}${sant ? '' : ' ' + JSON.stringify(info).slice(0, 1500)}`); };
const mappe = 'supabase/migrations/', mig = fs.readdirSync(path.join(root, mappe)).filter((f) => f.endsWith('.sql')).sort();
ok('Migrasjonene har dato og navn', mig.every((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f)), mig);

// Alt som har noe å si for tilgang og fart, som en liste med tekst
const avtrykk = async (pg) => (await pg.query(`
  select 'regel ' || tablename || ': ' || policyname || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '') as x from pg_policies where schemaname in ('public', 'storage')
  union all select 'funksjon ' || p.oid::regprocedure::text || ' ' || p.prosecdef || ' ' || coalesce(p.proconfig::text, '') || ' ' || md5(regexp_replace(p.prosrc, '\\s+', '', 'g')) || ' ' || has_function_privilege('anon', p.oid, 'execute') || ' ' || has_function_privilege('authenticated', p.oid, 'execute')
    from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  union all select 'indeks ' || indexdef from pg_indexes where schemaname = 'public'
  union all select 'trigger ' || tgrelid::regclass::text || ' ' || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'grense ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'kolonne ' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default, '') from information_schema.columns where table_schema = 'public'
  union all select 'rett ' || grantee || ' ' || table_name || '.' || column_name || ' ' || privilege_type from information_schema.column_privileges where table_schema = 'public' and grantee in ('anon', 'authenticated')
  union all select 'rls ' || relname || ' ' || relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
  order by 1`)).rows.map((r) => r.x);

const bygg = async (navn, filer) => {
  const pg = await nyDatabase();
  try { for (const f of filer) await pg.exec(sql(f)); ok(`${navn} kjører`, true); return pg; } catch (e) { ok(`${navn} kjører`, false, e.message); process.exit(1); }
};
const [ny, oppsett, eldre] = await Promise.all([
  bygg('Migrasjonene', mig.map((f) => mappe + f)),
  bygg('oppsett.sql', ['database/oppsett.sql']),
  bygg('oppsett.sql, og så oppdatering.sql to ganger', ['database/oppsett.sql', 'database/oppdatering.sql', 'database/oppdatering.sql'])
]);
const a = await avtrykk(ny);
for (const [navn, pg] of [['oppsett.sql', oppsett], ['oppdatering.sql', eldre]]) {
  const b = await avtrykk(pg);
  ok(`${navn} gir samme database som migrasjonene (${a.length} ting sammenlignet)`, a.join() === b.join(), { bareMigrasjoner: a.filter((x) => !b.includes(x)), bareFilen: b.filter((x) => !a.includes(x)) });
}
ok('Alle tabeller har Row Level Security', !a.some((x) => /^rls .* false$/.test(x)), a.filter((x) => /^rls .* false$/.test(x)));
ok('Funksjoner med utvidet tilgang har låst search_path', !a.some((x) => /^funksjon \S+.* true  /.test(x)));

const siste = (svar) => svar.filter((x) => x.rows && x.rows.length).pop().rows;
const tilgang = siste(await ny.exec(sql('database/test-tilgang.sql')));
ok(`Tilgangsreglene stopper det de skal (${tilgang.length} forsøk)`, tilgang.length > 20 && tilgang.every((r) => /^OK/.test(r.resultat)), tilgang.filter((r) => !/^OK/.test(r.resultat)));
const sjekk = siste(await ny.exec(sql('database/sjekk-sikkerhet.sql')));
ok(`Sikkerhetssjekken (${sjekk.length} punkter)`, sjekk.length > 50 && sjekk.every((r) => r.status === 'OK'), sjekk.filter((r) => r.status !== 'OK'));

console.log(feil ? `\n${feil} feil.` : '\nAlt er OK. Den ekte databasen er ikke rørt.');
process.exit(feil ? 1 : 0);
