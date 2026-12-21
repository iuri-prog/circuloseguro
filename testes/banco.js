// Banco Postgres em memória com as migrações reais e dados fictícios.
import { PGlite } from '@electric-sql/pglite';
import { readFile, readdir } from 'node:fs/promises';

const raiz = new URL('../', import.meta.url);
const ler = (p) => readFile(new URL(p, raiz), 'utf8');
export const u = (n) => '00000000-0000-4000-8000-0000000000' + String(n).padStart(2, '0');
export const caso = (n) => '00000000-0000-4000-9000-0000000000' + String(n).padStart(2, '0');

export async function novoBanco() {
  const db = new PGlite();
  const migracoes = (await readdir(new URL('supabase/migrations/', raiz))).filter((f) => f.endsWith('.sql')).sort();
  await db.exec(await ler('demo/simular_supabase.sql'));
  for (const m of migracoes) await db.exec(await ler('supabase/migrations/' + m));
  await db.exec(await ler('demo/dados_ficticios.sql'));

  // Chama como a API do Supabase chamaria: papel "authenticated" e dados do token.
  const como = (id, sql, args = [], { aal = 'aal2', papel = 'authenticated' } = {}) => db.transaction(async (t) => {
    await t.query("select set_config('request.jwt.claims',$1,true)", [id ? JSON.stringify({ sub: id, aal }) : '']);
    await t.exec('set local role ' + papel);
    return (await t.query(sql, args)).rows;
  });
  const rpc = async (n, fn, args = {}) => {
    const lista = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(',');
    return (await como(u(n), `select public.${fn}(${lista}) r`, Object.values(args)))[0].r;
  };
  return { db, como, rpc };
}
