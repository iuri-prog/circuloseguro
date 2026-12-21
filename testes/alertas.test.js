import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { novoBanco, u, caso } from './banco.js';
import { sha256, resolver } from '../publico/prova.js';

const { db, como, rpc } = await novoBanco();
const pub = async (fn, args = {}) => {
  const lista = Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(',');
  return (await como(null, `select public.${fn}(${lista}) r`, Object.values(args), { papel: 'anon' }))[0].r;
};
const relato = (p_prova) => pub('pub_enviar_relato', { p: JSON.stringify({ menor: false, quem: 'vitima', texto: 'Fictício' }), p_prova });
const rotina = () => db.exec('select privado.rotina()');
const enviados = async () => (await db.query('select * from net.pedidos order by id')).rows;
const conf = async () => (await db.query('select * from privado.configuracao')).rows[0];
const responder = (id, status, content = '{}') => db.query('insert into net._http_response (id, status_code, content) values ($1,$2,$3)', [id, status, content]);

test('SHA-256 do navegador igual ao padrão, em vários tamanhos', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 119, 120, 500]) {
    const b = Buffer.alloc(n, 'ç7');
    const meu = [...sha256(b)].map((x) => x.toString(16).padStart(8, '0')).join('');
    assert.equal(meu, createHash('sha256').update(b).digest('hex'), String(n));
  }
});

test('prova contra robôs: exige conta feita, assinada, recente e de uso único', async () => {
  const boa = await resolver(await pub('pub_desafio'));
  await relato(boa);
  await assert.rejects(relato(boa), /já foi recebido/);
  const outro = await pub('pub_desafio');
  for (const ruim of [null, '', 'x', outro, outro + ':', outro.replace('.16.', '.1.') + ':1', outro.slice(0, -1) + (outro.endsWith('0') ? '1' : '0') + ':1'])
    await assert.rejects(relato(ruim), { code: '22023' }, String(ruim));
  let n = 0;
  while (sha256(Buffer.from(`${outro}:${n}`))[0] >>> 16 === 0) n++;
  await assert.rejects(relato(`${outro}:${n}`), /não pôde ser conferido/);
  const velho = `${Math.floor(Date.now() / 1000) - 3600}.${'a'.repeat(32)}.16`;
  const mac = (await db.query('select privado.assinar($1) m', [velho])).rows[0].m;
  await assert.rejects(relato(await resolver(`${velho}.${mac}`)), /demorou demais/);
});

test('fica mais difícil quando chegam muitos pedidos', async () => {
  await db.exec("insert into privado.casos (areas) select '{psicologia}' from generate_series(1,140)");
  assert.ok(Number((await pub('pub_desafio')).split('.')[2]) >= 18);
  await db.exec("delete from privado.casos where codigo not in (select codigo from privado.casos where id::text like '00000000%') and encerrado_em is null");
});

test('alerta P0: sem dado do caso, repete até alguém assumir', async () => {
  await db.exec('delete from net.pedidos; update privado.configuracao set aviso_em = null');
  await rotina();
  let e = await enviados();
  assert.equal(e.length, 1);
  assert.equal(e[0].body.text, 'Há um alerta no portal da equipe. Entre para ver.');
  assert.doesNotMatch(JSON.stringify(e[0].body), /CS-|Fictíci|P0/);
  await responder(e[0].id, 200);
  await rotina();
  assert.equal((await enviados()).length, 1, 'não repete a cada minuto');
  await db.exec("update privado.configuracao set aviso_em = now() - interval '16 minutes'; update privado.casos set criado_em = now() - interval '1 hour' where codigo = 'CS-7F3A91'");
  await rotina();
  e = await enviados();
  assert.equal(e.length, 2, 'repete depois de 15 minutos');
  await responder(e[1].id, 500);
  await rotina();
  e = await enviados();
  assert.equal(e.length, 3, 'se falhou, tenta de novo já');
  await responder(e[2].id, 200);
  await rpc(1, 'cs_assumir_p0', { p_caso: caso(1) });
  await db.exec("update privado.configuracao set aviso_em = now() - interval '5 hours'");
  await rotina();
  assert.equal((await enviados()).length, 3, 'para quando alguém assume');
});

test('a rotina devolve convites vencidos à fila sem ninguém abrir o portal', async () => {
  await db.exec("update privado.encaminhamentos set prazo_em = now() - interval '1 minute' where situacao = 'proposto'");
  await rotina();
  assert.equal((await db.query("select 1 from privado.encaminhamentos where situacao = 'proposto'")).rows.length, 0);
});

test('Telegram: só liga a conversa que mostrar o código', async () => {
  const codigo = await rpc(1, 'cs_telegram_codigo');
  assert.equal(await rpc(1, 'cs_telegram_procurar'), null);
  const msg = (text, id, title) => ({ message: { text, chat: { id, title } } });
  await responder((await conf()).telegram_busca, 200, JSON.stringify({ result: [msg('/ligar 0000000000', 666, 'Intruso')] }));
  assert.equal(await rpc(1, 'cs_telegram_procurar'), null);
  assert.notEqual((await conf()).telegram_chat, '666');
  await responder((await conf()).telegram_busca, 200, JSON.stringify({ result: [msg('/ligar 0000000000', 666, 'Intruso'), msg(`/ligar@bot ${codigo}`, -42, 'Coordenação')] }));
  assert.equal(await rpc(1, 'cs_telegram_procurar'), 'Coordenação');
  const c = await conf();
  assert.deepEqual([c.telegram_chat, c.alerta_testado_em, c.telegram_codigo], ['-42', null, null]);
  await assert.rejects(rpc(1, 'cs_telegram_procurar'), /venceu/);
});

test('o portal só abre com tudo pronto e fecha sozinho se algo cair', async () => {
  const aberto = () => pub('pub_aberto');
  assert.equal(await aberto(), false, 'alerta ainda não testado na conversa nova');
  await rpc(1, 'cs_testar_alerta');
  await rpc(1, 'cs_confirmar_alerta');
  assert.equal(await aberto(), true);
  await rpc(1, 'cs_registrar_revisao', { p_tipo: 'juridica', p_por: '' });
  assert.equal(await aberto(), false);
  await assert.rejects(rpc(1, 'cs_registrar_revisao', { p_tipo: 'juridica', p_por: 'x' }), /nome e o registro/);
  await rpc(1, 'cs_registrar_revisao', { p_tipo: 'juridica', p_por: 'Advogada Fictícia, OAB 000' });
  assert.equal(await aberto(), true);
  await db.exec("update privado.configuracao set rotina_em = now() - interval '20 minutes'");
  assert.equal(await aberto(), false, 'agendador parado');
  await rotina();
  assert.equal(await aberto(), true);
  const s = await rpc(1, 'cs_situacao');
  assert.equal(s.revisoes.juridica.por, 'Advogada Fictícia, OAB 000');
  assert.doesNotMatch(JSON.stringify(s), /token-ficticio|-42/);
  for (const n of [3, 4, 7, 8, 11]) await assert.rejects(rpc(n, 'cs_situacao'), { code: '42501' });
});
