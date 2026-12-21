// Demonstração do portal público: o mesmo SQL do Supabase, em memória, com dados fictícios.
import { PGlite } from '/pglite/index.js';
import { traduzir } from '/conexao.js';

export async function conectar() {
  const db = new PGlite();
  for (const sql of await fetch('/demo/sql').then((r) => r.json())) await db.exec(sql);
  const chamar = async (nome, args = {}) => {
    const lista = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(',');
    const valores = Object.values(args).map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : v));
    try {
      return await db.transaction(async (t) => {
        await t.exec('set local role anon');
        return (await t.query(`select public.${nome}(${lista}) r`, valores)).rows[0].r;
      });
    } catch (e) { throw traduzir(e); }
  };
  // Só para os testes de tela: olhar o que chegou ao banco de mentira.
  window.bancoDeTeste = db;
  return chamar;
}
