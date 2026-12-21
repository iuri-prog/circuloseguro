// Demonstração: o mesmo SQL do Supabase, rodando em memória no navegador, com dados fictícios.
// Esta pasta não vai para o site publicado.
import { PGlite } from '/pglite/index.js';
import { traduzir, Aviso } from '/conexao.js';

const id = (n) => '00000000-0000-4000-8000-0000000000' + n;
export const CONTAS = [
  ['01', 'Coordenação'], ['02', 'Coordenação (segunda pessoa)'], ['03', 'Triagem'], ['04', 'Psicóloga com casos'],
  ['06', 'Advogada com caso'], ['10', 'Advogado sem casos'], ['07', 'Divulgação'], ['08', 'Cadastro em análise'], ['11', 'Conta nova, sem cadastro'],
].map(([n, rotulo]) => ({ email: n, rotulo }));

export async function conectar() {
  const db = new PGlite();
  for (const sql of await fetch('/demo/sql').then((r) => r.json())) await db.exec(sql);
  let conta = null, etapa = 'entrar';
  return {
    demo: true, contas: CONTAS,
    async etapa() { return etapa; },
    async entrar(email) {
      if (!CONTAS.some((c) => c.email === email)) throw new Aviso('Escolha uma conta fictícia da lista.');
      conta = email; etapa = email === '11' ? 'cadastrar-2f' : 'codigo';
    },
    async criarConta() {}, async pedirNovaSenha() {}, async trocarSenha() {},
    async iniciar2f() { return { id: 'demo', qr: '', segredo: 'DEMONSTRACAO' }; },
    async verificar(codigo) {
      if (codigo !== '000000') throw new Aviso('Na demonstração, o código é 000000.');
      etapa = 'dentro';
    },
    async sair() { conta = null; etapa = 'entrar'; },
    async rpc(nome, args = {}) {
      const lista = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(',');
      try {
        return await db.transaction(async (t) => {
          await t.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: id(conta), aal: 'aal2' })]);
          await t.exec('set local role authenticated');
          return (await t.query(`select public.${nome}(${lista}) r`, Object.values(args))).rows[0].r;
        });
      } catch (e) { throw traduzir(e); }
    },
  };
}
