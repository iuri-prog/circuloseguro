import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco, u, caso } from './banco.js';

// Nos dados fictícios: 6 é jurídico autorizado; 10 é jurídico sem autorização.
// Relatos com dossiê: casos 2, 8 e 9. O caso 10 é da vítima, sem autorização (b).
const { db, rpc } = await novoBanco();
const codigos = async (n = 6) => (await rpc(n, 'cs_conexoes')).relatos.map((r) => r.codigo).sort();
const consentir = (c, sim) => db.query("insert into privado.consentimentos (caso_id, tipo, concedido) values ($1, 'dossie', $2)", [caso(c), sim]);
const TODOS = ['CS-3D90AA', 'CS-A4417E', 'CS-B02E4D'];

test('só o jurídico autorizado entra; nem a coordenação vê', async () => {
  const chamadas = { cs_conexoes: {}, cs_dossies: {}, cs_abrir_dossie: { p_id: caso(1) }, cs_separar_pessoa: { p_caso: caso(2) },
    cs_criar_dossie: { p_casos: `{${caso(2)}}`, p_destino: 'Polícia', p_falta_apurar: 'Tudo' }, cs_aprovar_dossie: { p_id: caso(1), p_confirmo: true },
    cs_mesma_pessoa: { p_caso_a: caso(8), p_caso_b: caso(9), p_mesma: true }, cs_situacao_do_dado: { p_caso: caso(2), p_campo: 'nome', p_situacao: 'relatado', p_nota: '' } };
  for (const [fn, a] of Object.entries(chamadas))
    for (const n of [1, 3, 4, 7, 8, 10, 11]) await assert.rejects(rpc(n, fn, a), { code: '42501' }, `${fn} como ${n}`);
  assert.deepEqual(await codigos(), TODOS);
});

test('retirar o consentimento ou marcar impedimento tira o relato na hora', async () => {
  await consentir(8, false);
  assert.deepEqual(await codigos(), ['CS-3D90AA', 'CS-B02E4D']);
  await assert.rejects(rpc(6, 'cs_situacao_do_dado', { p_caso: caso(8), p_campo: 'nome', p_situacao: 'documentado', p_nota: 'Documento X' }), /sem autorização/);
  await consentir(8, true);
  await rpc(1, 'cs_marcar_impedimento', { p_caso: caso(9), p_perfil: u(6), p_impedido: true });
  assert.deepEqual(await codigos(), ['CS-A4417E', 'CS-B02E4D']);
  await rpc(1, 'cs_marcar_impedimento', { p_caso: caso(9), p_perfil: u(6), p_impedido: false });
  assert.deepEqual(await codigos(), TODOS);
});

test('duplicata é só sugerida; juntar e separar exigem uma pessoa', async () => {
  let x = await rpc(6, 'cs_conexoes');
  assert.deepEqual(x.possiveis, [{ a: caso(8), b: caso(9) }]);
  const pessoa = (y, c) => y.relatos.find((r) => r.caso === caso(c)).pessoa;
  assert.notEqual(pessoa(x, 8), pessoa(x, 9));
  await rpc(6, 'cs_mesma_pessoa', { p_caso_a: caso(8), p_caso_b: caso(9), p_mesma: true });
  x = await rpc(6, 'cs_conexoes');
  assert.equal(pessoa(x, 8), pessoa(x, 9));
  await rpc(6, 'cs_separar_pessoa', { p_caso: caso(9) });
  assert.equal((await rpc(6, 'cs_conexoes')).possiveis.length, 1);
  await rpc(6, 'cs_mesma_pessoa', { p_caso_a: caso(9), p_caso_b: caso(8), p_mesma: false });
  assert.equal((await rpc(6, 'cs_conexoes')).possiveis.length, 0);
});

test('cada dado tem situação, e mudar exige dizer em que se baseia', async () => {
  const mudar = (p_situacao, p_nota, p_campo = 'nome') => rpc(6, 'cs_situacao_do_dado', { p_caso: caso(8), p_campo, p_situacao, p_nota });
  const nome = async () => (await rpc(6, 'cs_conexoes')).relatos.find((r) => r.caso === caso(8)).dados.nome;
  assert.equal((await nome()).situacao, 'relatado');
  await assert.rejects(mudar('documentado', ''), /em que se baseia/);
  await assert.rejects(mudar('culpado', 'porque sim'), /situação/);
  await assert.rejects(mudar('documentado', 'Contrato X', 'funcao'), /não foi informado/);
  await mudar('documentado', 'Contrato fictício, página 1');
  assert.deepEqual(await nome(), { valor: 'Fulano Inventado', situacao: 'documentado', nota: 'Contrato fictício, página 1' });
});

test('dossiê: exige aprovação, não traz identidade e para se a vítima desistir', async () => {
  const criar = (cs) => rpc(6, 'cs_criar_dossie', { p_casos: `{${cs.map(caso)}}`, p_destino: 'Ministério Público (fictício)', p_falta_apurar: 'Conferir datas.' });
  await assert.rejects(criar([2, 10]), /autorização para dossiê/);
  await assert.rejects(criar([]), /ao menos um/);
  await criar([8, 9]);
  const [d] = await rpc(6, 'cs_dossies');
  assert.deepEqual([d.relatos, d.aprovado_em], [['CS-3D90AA', 'CS-A4417E'], null]);
  await assert.rejects(rpc(6, 'cs_aprovar_dossie', { p_id: d.id, p_confirmo: false }), /revisou/);
  await rpc(6, 'cs_aprovar_dossie', { p_id: d.id, p_confirmo: true });
  await assert.rejects(rpc(6, 'cs_aprovar_dossie', { p_id: d.id, p_confirmo: true }), /já foi aprovado/);
  const x = await rpc(6, 'cs_abrir_dossie', { p_id: d.id });
  assert.equal(x.relatos.length, 2);
  assert.match(x.aprovado_por, /Gama, OAB/);
  assert.doesNotMatch(JSON.stringify(x), /pessoa0[89]@|Apelido fictício/);
  const log = await rpc(1, 'cs_acessos');
  for (const a of ['dossie_criado', 'dossie_aprovado', 'dossie_exportado']) assert.ok(log.some((l) => l.acao === a && l.caso === 'CS-A4417E'), a);
  await consentir(9, false);
  await assert.rejects(rpc(6, 'cs_abrir_dossie', { p_id: d.id }), /retirou a autorização/);
  assert.equal((await rpc(6, 'cs_dossies'))[0].valido, false);
  await consentir(9, true);
});

test('autorização do jurídico: só pela coordenação, e cai com a suspensão', async () => {
  await assert.rejects(rpc(1, 'cs_autorizar_juridico', { p_perfil: u(4), p_autoriza: true }), /ativa do jurídico/);
  await rpc(1, 'cs_autorizar_juridico', { p_perfil: u(10), p_autoriza: true });
  assert.equal((await rpc(10, 'cs_meu_perfil')).dossie, true);
  await codigos(10);
  await rpc(1, 'cs_decidir', { p_perfil: u(10), p_situacao: 'suspenso' });
  await rpc(1, 'cs_decidir', { p_perfil: u(10), p_situacao: 'ativo' });
  await assert.rejects(codigos(10), { code: '42501' });
});

test('exclusão de dados: caso encerrado, código conferido e nada para trás', async () => {
  const excluir = (p_codigo) => rpc(1, 'cs_excluir_dados', { p_caso: caso(9), p_codigo });
  await assert.rejects(excluir('CS-3D90AA'), /Encerre/);
  await rpc(1, 'cs_encerrar_caso', { p_caso: caso(9) });
  assert.ok((await rpc(1, 'cs_encerrados')).some((c) => c.id === caso(9)));
  await assert.rejects(excluir('CS-000000'), /código do caso/);
  await assert.rejects(rpc(3, 'cs_excluir_dados', { p_caso: caso(9), p_codigo: 'CS-3D90AA' }), { code: '42501' });
  await excluir('cs-3d90aa');
  for (const t of ['identidades', 'relatos', 'apontados', 'mensagens', 'acompanhamento', 'dados_situacao'])
    assert.equal((await db.query(`select 1 from privado.${t} where caso_id = $1`, [caso(9)])).rows.length, 0, t);
  assert.equal((await db.query('select 1 from privado.casos where id = $1', [caso(9)])).rows.length, 1);
  assert.deepEqual(await codigos(), ['CS-A4417E', 'CS-B02E4D']);
});
