import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco, u, caso } from './banco.js';

const { db, como, rpc } = await novoBanco();
const NEGADO = { code: '42501' };
// 1-2 coordenação, 3 triagem, 4-5 psicologia, 6 e 10 jurídico, 7 divulgação, 8-9 pendentes, 11 sem cadastro.
const LEITURA = {
  cs_meus_convites: [[4, 5, 6, 10], {}], cs_meus_casos: [[4, 5, 6, 10], {}],
  cs_fila: [[1, 2, 3], {}], cs_caso: [[1, 2, 3], { p_caso: caso(4) }],
  cs_contato_do_caso: [[1, 2, 3], { p_caso: caso(4), p_motivo: 'retorno' }],
  cs_sugerir: [[1, 2], { p_caso: caso(4), p_area: 'juridico' }],
  cs_equipe: [[1, 2], {}], cs_acessos: [[1, 2], {}], cs_estatisticas: [[1, 2, 7], {}],
};
const SO_COORD = {
  cs_propor: { p_caso: caso(4), p_voluntario: u(6), p_conflito_conferido: true }, cs_assumir_p0: { p_caso: caso(1) },
  cs_marcar_impedimento: { p_caso: caso(4), p_perfil: u(6), p_impedido: true }, cs_encerrar_caso: { p_caso: caso(4) },
  cs_conferir: { p_perfil: u(8), p_etapa: 'termo', p_ok: true }, cs_decidir: { p_perfil: u(8), p_situacao: 'ativo' },
};
const COORD_E_TRIAGEM = {
  cs_confirmar_prioridade: { p_caso: caso(4), p_prioridade: 'P3' }, cs_salvar_resumo: { p_caso: caso(4), p_resumo: 'x' },
  cs_registrar_concordancia: { p_id: null, p_concorda: true },
};

test('leitura: cada perfil só chama o que lhe cabe', async () => {
  for (const [fn, [ok, args]] of Object.entries(LEITURA))
    for (let n = 1; n <= 11; n++)
      if (ok.includes(n)) await rpc(n, fn, args);
      else await assert.rejects(rpc(n, fn, args), NEGADO, `${fn} como ${n}`);
});

test('escrita: perfis sem permissão são barrados', async () => {
  for (const [fn, a] of Object.entries(SO_COORD))
    for (const n of [3, 4, 6, 7, 8, 11]) await assert.rejects(rpc(n, fn, a), NEGADO, `${fn} como ${n}`);
  for (const [fn, a] of Object.entries(COORD_E_TRIAGEM))
    for (const n of [4, 6, 7, 8, 11]) await assert.rejects(rpc(n, fn, a), NEGADO, `${fn} como ${n}`);
});

test('toda função pública exige segundo fator e recusa quem não entrou', async () => {
  const { rows } = await db.query(`select proname, oidvectortypes(proargtypes) tipos from pg_proc
    where pronamespace = 'public'::regnamespace and proname like 'cs\\_%'`);
  assert.equal(rows.length, 26);
  for (const f of rows) {
    const nulos = f.tipos ? f.tipos.split(', ').map((t) => 'null::' + t).join(',') : '';
    const sql = `select public.${f.proname}(${nulos})`;
    await assert.rejects(como(u(1), sql, [], { aal: 'aal1' }), /código de verificação/, f.proname + ' sem segundo fator');
    await assert.rejects(como(null, sql), /código de verificação/, f.proname + ' sem sessão');
    await assert.rejects(como(null, sql, [], { papel: 'anon' }), /permission denied/, f.proname + ' anônimo');
  }
});

test('tabelas e funções internas são inacessíveis direto, até para a coordenação', async () => {
  const { rows } = await db.query("select relname t, relrowsecurity rls from pg_class where relnamespace = 'privado'::regnamespace and relkind = 'r'");
  assert.equal(rows.length, 13);
  for (const { t, rls } of rows) {
    assert.ok(rls, t);
    for (const papel of ['anon', 'authenticated'])
      await assert.rejects(como(u(1), `select * from privado.${t}`, [], { papel }), /permission denied/);
  }
  await assert.rejects(como(u(1), "select privado.registrar('x')"), /permission denied/);
});

test('registro de acessos não pode ser alterado nem apagado', async () => {
  for (const sql of ["update privado.acessos set acao = 'x'", 'delete from privado.acessos', 'truncate privado.acessos'])
    await assert.rejects(db.exec(sql), NEGADO);
});

test('convites, casos e fila não trazem nome, contato nem id do caso', async () => {
  const convites = JSON.stringify(await rpc(4, 'cs_meus_convites'));
  assert.match(convites, /CS-C9D517/);
  for (const s of [convites, JSON.stringify(await rpc(4, 'cs_meus_casos'))])
    assert.doesNotMatch(s, /exemplo\.invalid|Apelido|4000-9000/);
  assert.doesNotMatch(JSON.stringify(await rpc(1, 'cs_caso', { p_caso: caso(2) })), /exemplo\.invalid|Apelido/);
  assert.equal((await rpc(3, 'cs_caso', { p_caso: caso(2) })).equipe, undefined);
});

test('impedimento: o caso some por completo para a pessoa citada', async () => {
  await rpc(1, 'cs_marcar_impedimento', { p_caso: caso(2), p_perfil: u(2), p_impedido: true });
  assert.doesNotMatch(JSON.stringify(await rpc(2, 'cs_fila')), /CS-B02E4D/);
  assert.doesNotMatch(JSON.stringify(await rpc(2, 'cs_acessos')), /CS-B02E4D|impedimento/);
  assert.match(JSON.stringify(await rpc(1, 'cs_acessos')), /impedimento_marcado/);
  for (const [fn, a] of [['cs_caso', {}], ['cs_contato_do_caso', { p_motivo: 'retorno' }], ['cs_encerrar_caso', {}],
    ['cs_marcar_impedimento', { p_perfil: u(4), p_impedido: false }]])
    await assert.rejects(rpc(2, fn, { p_caso: caso(2), ...a }), { message: 'Caso não encontrado.' });
  await assert.rejects(rpc(1, 'cs_marcar_impedimento', { p_caso: caso(2), p_perfil: u(1), p_impedido: true }), /outra pessoa/);
});

test('impedimento interrompe o atendimento e corta o contato', async () => {
  const [meu] = await rpc(4, 'cs_meus_casos');
  assert.match((await rpc(4, 'cs_contato_do_meu_caso', { p_id: meu.id })).contato, /exemplo/);
  await assert.rejects(rpc(5, 'cs_contato_do_meu_caso', { p_id: meu.id }), NEGADO);
  await rpc(1, 'cs_marcar_impedimento', { p_caso: caso(6), p_perfil: u(4), p_impedido: true });
  await assert.rejects(rpc(4, 'cs_contato_do_meu_caso', { p_id: meu.id }), NEGADO);
  assert.deepEqual(await rpc(4, 'cs_meus_casos'), []);
});

test('ninguém se cadastra como coordenação nem ganha acesso sozinho', async () => {
  const f = { p_nome: 'Teste', p_papel: 'coordenacao', p_contato: 'a@exemplo.invalid', p_registro: '', p_cidade: 'Natal', p_uf: 'RN',
    p_experiencia: '', p_disponibilidade: '', p_limite: 1, p_vinculos: 'Nenhum' };
  await assert.rejects(rpc(11, 'cs_enviar_cadastro', f), /área de atuação/);
  await assert.rejects(rpc(11, 'cs_enviar_cadastro', { ...f, p_papel: 'juridico' }), /CRP ou OAB/);
  await rpc(11, 'cs_enviar_cadastro', { ...f, p_papel: 'psicologia', p_registro: 'CRP 00/9' });
  assert.equal((await rpc(11, 'cs_meu_perfil')).situacao, 'pendente');
  await assert.rejects(rpc(11, 'cs_enviar_cadastro', { ...f, p_papel: 'triagem' }), /já foi enviado/);
  await assert.rejects(rpc(11, 'cs_meus_convites'), NEGADO);
  await assert.rejects(rpc(1, 'cs_decidir', { p_perfil: u(1), p_situacao: 'suspenso' }), NEGADO);
});
