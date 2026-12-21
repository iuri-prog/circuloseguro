-- Imita o mínimo do Supabase para a demonstração e os testes. NÃO rode no Supabase.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true),'')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
grant usage on schema auth, public to anon, authenticated;

-- Cofre e chamadas de rede de mentira: guardam o pedido e não enviam nada.
create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('telegram_token', 'token-ficticio');
create schema net;
create table net.pedidos (id bigint generated always as identity, url text, body jsonb);
create table net._http_response (id bigint, status_code int, content text);
create function net.http_post(url text, body jsonb default '{}') returns bigint language sql as $$ insert into net.pedidos (url, body) values (url, body) returning id $$;
create function net.http_get(url text) returns bigint language sql as $$ insert into net.pedidos (url) values (url) returning id $$;
