import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco, u, caso } from './banco.js';

const { db, rpc } = await novoBanco();
const propor = (c, v, ok = true) => rpc(1, 'cs_propor', { p_caso: caso(c), p_voluntario: u(v), p_conflito_conferido: ok });
const prioridade = (c, p) => rpc(3, 'cs_confirmar_prioridade', { p_caso: caso(c), p_prioridade: p });
const apoio = (c, sim) => db.query("insert into privado.consentimentos (caso_id, tipo, concedido) values ($1, 'apoio', $2)", [caso(c), sim]);

test('regras de prioridade', async () => {
  const regras = [['{risco_a_vida,sofrimento_intenso}', 'P0'], ['{ameaca_em_curso}', 'P0'], ['{agressao_em_curso}', 'P0'], ['{carcere}', 'P0'],
    ['{chantagem}', 'P1'], ['{perseguicao}', 'P1'], ['{perda_em_andamento}', 'P1'], ['{violencia_sexual_recente}', 'P1'], ['{contato_continuo}', 'P1'],
    ['{sofrimento_intenso}', 'P2'], ['{prazo_juridico}', 'P2'], ['{}', 'P3']];
  for (const [s, p] of regras)
    assert.equal((await db.query('select privado.prioridade_por_sinais($1::text[]) p', [s])).rows[0].p, p, s);
});

test('fila: prioridade primeiro, depois ordem de chegada', async () => {
  const f = await rpc(3, 'cs_fila');
  assert.deepEqual(f.map((c) => c.prioridade), ['P0', 'P1', 'P1', 'P2', 'P2', 'P3', 'P3', 'P3', 'P3', 'P3']);
  const p3 = f.filter((c) => c.prioridade === 'P3');
  assert.ok(new Date(p3[0].criado_em) < new Date(p3[1].criado_em));
});

test('P0: só reclassifica depois que a coordenação assume, e nunca vira convite', async () => {
  await assert.rejects(prioridade(1, 'P2'), /assumir/);
  await assert.rejects(rpc(1, 'cs_encerrar_caso', { p_caso: caso(1) }), /Assuma/);
  await prioridade(1, 'P0');
  await assert.rejects(propor(1, 10), /P0/);
  await rpc(1, 'cs_assumir_p0', { p_caso: caso(1) });
  await prioridade(1, 'P1');
  await prioridade(1, 'P0');
  await assert.rejects(prioridade(1, 'P2'), /assumir/);
});

test('convite exige prioridade, resumo, conflito conferido, maioridade e consentimento', async () => {
  await assert.rejects(propor(4, 10), /prioridade/);
  await prioridade(4, 'P3');
  await assert.rejects(propor(4, 10), /resumo/);
  await rpc(3, 'cs_salvar_resumo', { p_caso: caso(4), p_resumo: 'Pessoa adulta busca orientação.' });
  await assert.rejects(propor(4, 10, false), /conflito/);
  await assert.rejects(propor(4, 10, null), /conflito/);
  await assert.rejects(propor(4, 4), /não está disponível/);
  await assert.rejects(propor(4, 8), /não está disponível/);
  await assert.rejects(propor(7, 4), /menor de 18/);
  await apoio(4, false);
  await assert.rejects(propor(4, 10), /consentimento/);
  await apoio(4, true);
});

test('fluxo completo: contato só depois do aceite E da concordância', async () => {
  const s = await rpc(1, 'cs_sugerir', { p_caso: caso(2), p_area: 'juridico' });
  assert.equal(s[0].id, u(10), 'mesma UF primeiro');
  await propor(2, 10);
  await assert.rejects(propor(2, 6), /Já existe/);
  const [c] = await rpc(10, 'cs_meus_convites');
  assert.ok(Math.abs((new Date(c.prazo_em) - Date.now()) / 36e5 - 24) < 0.1, 'P1 tem 24 horas');
  const contato = () => rpc(10, 'cs_contato_do_meu_caso', { p_id: c.id });
  await assert.rejects(contato(), { code: '42501' });
  await assert.rejects(rpc(6, 'cs_responder_convite', { p_id: c.id, p_aceita: true }), /não está mais/);
  await rpc(10, 'cs_responder_convite', { p_id: c.id, p_aceita: true });
  await assert.rejects(contato(), { code: '42501' });
  await rpc(3, 'cs_registrar_concordancia', { p_id: c.id, p_concorda: true });
  assert.ok((await contato()).contato);
  assert.ok((await rpc(1, 'cs_acessos')).some((a) => a.acao === 'contato_visto' && a.quem.includes('Zeta')));
  await apoio(2, false);
  await assert.rejects(contato(), { code: '42501' }, 'consentimento retirado');
});

test('recusa e prazo vencido devolvem o caso à fila', async () => {
  const [c] = await rpc(4, 'cs_meus_convites');
  await rpc(4, 'cs_responder_convite', { p_id: c.id, p_aceita: false });
  const s = await rpc(1, 'cs_sugerir', { p_caso: caso(3), p_area: 'psicologia' });
  assert.deepEqual(s.map((x) => x.id), [u(5)], 'quem recusou não é sugerido de novo');
  await propor(3, 5);
  const [d] = await rpc(5, 'cs_meus_convites');
  await db.query("update privado.encaminhamentos set prazo_em = now() - interval '1 minute' where id = $1", [d.id]);
  await assert.rejects(rpc(5, 'cs_responder_convite', { p_id: d.id, p_aceita: true }), /não está mais/);
  assert.deepEqual((await rpc(3, 'cs_fila')).find((x) => x.codigo === 'CS-C9D517').encaminhamentos, []);
});

test('limite de casos é respeitado', async () => {
  await db.query('update privado.voluntarios set limite_casos = 1 where perfil_id = $1', [u(6)]);
  const s = await rpc(1, 'cs_sugerir', { p_caso: caso(4), p_area: 'juridico' });
  assert.ok(!s.some((x) => x.id === u(6)));
  await assert.rejects(propor(4, 6), /não está disponível/);
});

test('aprovação exige todas as etapas, e suspensão corta o acesso na hora', async () => {
  const decidir = (n, s) => rpc(1, 'cs_decidir', { p_perfil: u(n), p_situacao: s });
  for (const e of ['registro', 'entrevista', 'conflito', 'termo']) {
    await assert.rejects(decidir(8, 'ativo'), /Faltam/);
    await rpc(1, 'cs_conferir', { p_perfil: u(8), p_etapa: e, p_ok: true });
  }
  await decidir(8, 'ativo');
  await rpc(8, 'cs_meus_convites');
  await decidir(8, 'suspenso');
  await assert.rejects(rpc(8, 'cs_meus_convites'), { code: '42501' });
  await assert.rejects(decidir(2, 'suspenso'), /duas pessoas/);
});

test('estatísticas: nada abaixo de 10 e nada dedutível por subtração', async () => {
  const e = await rpc(7, 'cs_estatisticas');
  for (const g of ['mes', 'uf', 'prioridade']) {
    const v = Object.values(e[g]);
    assert.ok(v.every((n) => n === null || n >= 10));
    const ocultos = v.filter((n) => n === null).length;
    if (ocultos) {
      assert.ok(ocultos >= 2, g);
      assert.ok(e.total - v.reduce((a, b) => a + (b ?? 0), 0) >= 10, g);
    }
  }
  const ocultar = async (x) => (await db.query('select privado.ocultar_pequenos($1::jsonb) r', [JSON.stringify(x)])).rows[0].r;
  assert.deepEqual(await ocultar({ a: 40, b: 12, c: 3 }), { a: 40, b: null, c: null });
  assert.deepEqual(await ocultar({ a: 40, b: 12, c: 3, d: 2 }), { a: 40, b: null, c: null, d: null });
  assert.deepEqual(await ocultar({ a: 40, b: 8, c: 7 }), { a: 40, b: null, c: null });
});
