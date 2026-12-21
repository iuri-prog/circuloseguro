import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco, u, caso } from './banco.js';
import { resolver } from '../publico/prova.js';

const { db, como, rpc } = await novoBanco();
const pub = async (fn, args = {}) => {
  const lista = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(',');
  return (await como(null, `select public.${fn}(${lista}) r`, Object.values(args), { papel: 'anon' }))[0].r;
};
const AJUDA = { p_perigo: 'nao', p_menor: false, p_ajuda: 'juridico', p_apelido: 'Teste', p_contato: 'teste@exemplo.invalid',
  p_forma: 'Mensagem', p_horario: 'Noite', p_autoriza: true };
const RELATO = { menor: false, quem: 'vitima', anonimo: true, texto: 'Texto fictício do relato.', categorias: ['golpe', 'manipulacao'],
  valor: 'R$ 500', apoio: true, dossie: true, publico: false };
const prova = async () => resolver(await pub('pub_desafio'));
const ajuda = async (x = {}) => pub('pub_pedir_ajuda', { ...AJUDA, ...x, p_prova: await prova() });
const relato = async (x = {}) => pub('pub_enviar_relato', { p: JSON.stringify({ ...RELATO, ...x }), p_prova: await prova() });
const ultimo = async () => (await db.query(`select c.* from privado.casos c join privado.acompanhamento a on a.caso_id = c.id
  order by c.criado_em desc limit 1`)).rows[0];
const impedidos = async (id) => (await db.query('select perfil_id from privado.impedimentos where caso_id = $1 order by 1', [id])).rows.map((r) => r.perfil_id);

test('fechado por padrão: exige as três revisões e alguém na coordenação', async () => {
  await db.exec('update privado.configuracao set revisao_seguranca_em = null');
  assert.equal(await pub('pub_aberto'), false);
  await assert.rejects(ajuda(), /ainda não está recebendo/);
  await assert.rejects(relato(), /ainda não está recebendo/);
  await db.exec('update privado.configuracao set revisao_seguranca_em = current_date');
  await db.query("update privado.perfis set situacao = 'suspenso' where id = $1", [u(2)]);
  assert.equal(await pub('pub_aberto'), true, 'uma pessoa na coordenação basta');
  await db.query("update privado.perfis set situacao = 'suspenso' where papel = 'coordenacao'");
  assert.equal(await pub('pub_aberto'), false, 'sem ninguém na coordenação, fecha');
  await db.query("update privado.perfis set situacao = 'ativo' where papel = 'coordenacao'");
  assert.equal(await pub('pub_aberto'), true);
});

test('quem não entrou só alcança as funções públicas', async () => {
  const { rows } = await db.query(`select proname from pg_proc where pronamespace = 'public'::regnamespace
    and has_function_privilege('anon', oid, 'execute') order by 1`);
  assert.deepEqual(rows.map((r) => r.proname),
    ['pub_aberto', 'pub_acompanhar', 'pub_autorizar', 'pub_desafio', 'pub_enviar_relato', 'pub_escrever', 'pub_pedir_ajuda']);
});

test('pedido de ajuda: prioridade, área e código', async () => {
  const codigo = await ajuda();
  assert.match(codigo, /^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$/);
  let c = await ultimo();
  assert.deepEqual([c.prioridade_sugerida, c.areas, c.origem], ['P3', ['juridico'], 'ajuda']);
  const r = await pub('pub_acompanhar', { p_codigo: ' ' + codigo.toLowerCase().replaceAll('-', ' ') });
  assert.equal(r.apoio, true);
  assert.doesNotMatch(JSON.stringify(r), /exemplo\.invalid|Teste|CS-/);
  for (const [p, s] of [['sim', 'risco_imediato'], ['nao_sei', 'perigo_incerto']]) {
    await ajuda({ p_perigo: p }); c = await ultimo();
    assert.deepEqual([c.prioridade_sugerida, c.sinais], ['P0', [s]]);
  }
  await assert.rejects(ajuda({ p_autoriza: false }), /autorização/);
  await assert.rejects(ajuda({ p_contato: ' ' }), /contato seguro/);
  await assert.rejects(ajuda({ p_menor: null }), /duas primeiras/);
});

test('o código é guardado só como hash, e código errado não revela nada', async () => {
  const codigo = await ajuda();
  const { rows } = await db.query('select hash from privado.acompanhamento');
  assert.ok(!rows.some((r) => Buffer.from(r.hash).toString().includes(codigo.replaceAll('-', ''))));
  for (const p_codigo of ['', null, 'AAAA-AAAA-AAAA-AAAA', "' or 1=1"])
    await assert.rejects(pub('pub_acompanhar', { p_codigo }), /não encontrado/);
});

test('menor de 18: pedido chega à coordenação, e o relato não abre', async () => {
  await ajuda({ p_menor: true });
  assert.equal((await ultimo()).menor_de_18, true);
  for (const menor of [true, null, undefined]) await assert.rejects(relato({ menor }), /maiores de 18/);
});

test('relato anônimo não guarda identidade; o texto não volta para a tela pública', async () => {
  const codigo = await relato({ contato: 'nao-guardar@exemplo.invalid', apelido: 'Não guardar' });
  const c = await ultimo();
  assert.equal(c.anonimo, true);
  assert.equal((await db.query('select 1 from privado.identidades where caso_id = $1', [c.id])).rows.length, 0);
  assert.doesNotMatch(JSON.stringify(await pub('pub_acompanhar', { p_codigo: codigo })), /Texto fictício|500|golpe/);
  const lido = await rpc(3, 'cs_relato', { p_caso: c.id });
  assert.equal(lido.relato.texto, RELATO.texto);
  assert.deepEqual(lido.relato.detalhes, { valor: 'R$ 500' });
  assert.equal(await rpc(3, 'cs_contato_do_caso', { p_caso: c.id, p_motivo: 'retorno' }), null);
  for (const n of [4, 6, 7, 8, 11]) await assert.rejects(rpc(n, 'cs_relato', { p_caso: c.id }), { code: '42501' });
  assert.ok((await rpc(1, 'cs_acessos')).some((a) => a.acao === 'relato_lido' && a.caso === c.codigo));
});

test('identificado exige contato, e o envio falho não deixa nada para trás', async () => {
  const antes = (await db.query('select count(*)::int n from privado.casos')).rows[0].n;
  await assert.rejects(relato({ anonimo: false }), /contato seguro/);
  await assert.rejects(relato({ texto: 'a'.repeat(20001) }), /limite/);
  await assert.rejects(relato({ categorias: ['inventada'] }));
  await assert.rejects(relato({ texto: ' ', categorias: [] }), /ao menos uma opção/);
  assert.equal((await db.query('select count(*)::int n from privado.casos')).rows[0].n, antes);
});

test('relato original não muda; adendo entra à parte', async () => {
  const codigo = await relato();
  const c = await ultimo();
  await assert.rejects(db.query("update privado.relatos set texto = 'x' where caso_id = $1", [c.id]), /não pode ser alterado/);
  await pub('pub_escrever', { p_codigo: codigo, p_tipo: 'adendo', p_texto: 'Correção fictícia.' });
  const l = await rpc(1, 'cs_relato', { p_caso: c.id });
  assert.equal(l.relato.texto, RELATO.texto);
  assert.equal(l.mensagens[0].texto, 'Correção fictícia.');
});

test('mensagens: a equipe responde, e quem tem o código lê', async () => {
  const codigo = await relato();
  const c = await ultimo();
  await rpc(3, 'cs_enviar_mensagem', { p_caso: c.id, p_texto: 'Olá, recebemos.' });
  const r = await pub('pub_acompanhar', { p_codigo: codigo });
  assert.equal(r.mensagens[0].texto, 'Olá, recebemos.');
  assert.doesNotMatch(JSON.stringify(r), /Triagem Fictícia/);
  for (let i = 0; i < 30; i++) await pub('pub_escrever', { p_codigo: codigo, p_tipo: 'mensagem', p_texto: 'x' });
  await assert.rejects(pub('pub_escrever', { p_codigo: codigo, p_tipo: 'mensagem', p_texto: 'x' }), /muitas mensagens/);
});

test('consentimentos são separados, revogáveis e só da vítima', async () => {
  const codigo = await relato();
  const ler = async () => { const r = await pub('pub_acompanhar', { p_codigo: codigo }); return [r.apoio, r.dossie, r.publico]; };
  assert.deepEqual(await ler(), [true, true, false]);
  await pub('pub_autorizar', { p_codigo: codigo, p_tipo: 'dossie', p_concede: false });
  assert.deepEqual(await ler(), [true, false, false]);
  await pub('pub_autorizar', { p_codigo: codigo, p_tipo: 'publico', p_concede: true });
  assert.deepEqual(await ler(), [true, false, true]);
  const outro = await relato({ quem: 'testemunha', dossie: true, publico: true });
  const r = await pub('pub_acompanhar', { p_codigo: outro });
  assert.deepEqual([r.dossie, r.publico, r.pode_dossie], [false, false, false]);
  await assert.rejects(pub('pub_autorizar', { p_codigo: outro, p_tipo: 'dossie', p_concede: true }), /Só a pessoa que viveu/);
});

test('pessoa da equipe apontada no relato perde o caso na hora', async () => {
  const casos = [
    [{ ap_nome: 'coordenador ficticio dois' }, [u(2)]],
    [{ ap_redes: 'https://rede.invalid/ficticio.dois_coordenador' }, [u(2)]],
    [{ texto: 'Foi a Triagem Fictícia quem fez isso.' }, [u(3)]],
    [{ ap_nome: 'Pessoa Qualquer', ap_grupo: 'Grupo Exemplo' }, []],
  ];
  for (const [x, esperados] of casos) {
    await relato(x);
    const c = await ultimo();
    const i = await impedidos(c.id);
    for (const e of esperados) assert.ok(i.includes(e), JSON.stringify(x));
    if (!esperados.length) assert.deepEqual(i, []);
    for (const e of esperados) await assert.rejects(rpc(Number(e.slice(-2)), 'cs_relato', { p_caso: c.id }), /não encontrado/);
  }
});

test('nome curto: um só nome basta, e quem entra depois também é conferido', async () => {
  const p = async (...a) => (await db.query('select privado.parece_ser($1,$2,$3,$4) r', a)).rows[0].r;
  assert.equal(await p('Iuri', 'Iúri Silva', '', ''), true);
  assert.equal(await p('Ana Souza Lima', 'Ana', '', ''), true);
  assert.equal(await p('Ana Souza Lima', 'Ana Pereira', '', ''), false);
  assert.equal(await p('Ana Souza Lima', '', '', 'A Ana me ajudou'), false);
  assert.equal(await p('Ana Souza Lima', '', '', ''), false);
  await relato({ ap_nome: 'Advogado Fictício Delta' });
  const c = await ultimo();
  await db.query("update privado.perfis set nome = 'Outro Nome Delta' where id = $1", [u(8)]);
  await db.query('delete from privado.impedimentos where caso_id = $1 and perfil_id = $2', [c.id, u(8)]);
  await db.query("update privado.perfis set nome = 'Advogado Fictício Delta', situacao = 'ativo' where id = $1", [u(8)]);
  assert.ok((await impedidos(c.id)).includes(u(8)));
});

test('a triagem sabe que há pessoa apontada, mas não vê os dados', async () => {
  await relato({ ap_nome: 'Nome Muito Específico' });
  const c = await ultimo();
  const s = JSON.stringify([await rpc(1, 'cs_relato', { p_caso: c.id }), await rpc(1, 'cs_caso', { p_caso: c.id })]);
  assert.match(s, /"tem_apontado":true/);
  assert.doesNotMatch(s, /Muito Específico/);
});

test('cada pedido e relato que chega fica no registro de acessos, sem dado da pessoa', async () => {
  await ajuda();
  const a = await ultimo();
  await relato();
  const r = await ultimo();
  const { rows } = await db.query("select acao, caso_id, perfil_id, detalhe from privado.acessos where caso_id = any($1) and acao like '%_recebido' order by id", [[a.id, r.id]]);
  assert.deepEqual(rows.map((x) => [x.acao, x.caso_id, x.perfil_id, x.detalhe]), [['pedido_recebido', a.id, null, ''], ['relato_recebido', r.id, null, '']]);
});
