/* En Postgres i minnet (PGlite) som ligner på Supabase, til testene. Rører aldri den ekte databasen. */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = path.resolve(process.argv[2] || root, 'node_modules/@electric-sql/pglite/dist');
const { PGlite } = await import(pathToFileURL(path.join(mod, 'index.js')));
const { pgcrypto } = await import(pathToFileURL(path.join(mod, 'contrib/pgcrypto.js')));
// f er stien fra rotmappen, for eksempel database/oppsett.sql
export const sql = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/create extension if not exists pg_net;/g, '');


export async function nyDatabase() {
  // Det Supabase har fra før
  const pg = new PGlite({ extensions: { pgcrypto } });
  await pg.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema net;
  create table auth.users (id uuid primary key, email text, phone text, email_confirmed_at timestamptz, banned_until timestamptz,
    raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', created_at timestamptz default now(),
    instance_id uuid, aud text, role text, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz default now());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
  create table net.calls (body jsonb);
  create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql as $$ insert into net.calls values (body); select 1::bigint $$;
  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;`);
  return pg;
}
