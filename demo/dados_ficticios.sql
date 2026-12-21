-- Pessoas, casos e contatos inventados. NÃO rode no Supabase.
insert into auth.users select ('00000000-0000-4000-8000-0000000000' || lpad(i::text,2,'0'))::uuid, 'u' || i from generate_series(1,11) i;
insert into privado.perfis (id, nome, papel, situacao)
select ('00000000-0000-4000-8000-0000000000' || n)::uuid, nome, papel, sit from (values
 ('01','Coordenadora Fictícia Um','coordenacao','ativo'), ('02','Coordenador Fictício Dois','coordenacao','ativo'),
 ('03','Triagem Fictícia','triagem','ativo'), ('04','Psicóloga Fictícia Alfa','psicologia','ativo'),
 ('05','Psicólogo Fictício Beta','psicologia','ativo'), ('06','Advogada Fictícia Gama','juridico','ativo'),
 ('07','Divulgação Fictícia','divulgacao','ativo'), ('08','Advogado Fictício Delta','juridico','pendente'),
 ('09','Psicóloga Fictícia Épsilon','psicologia','pendente'), ('10','Advogado Fictício Zeta','juridico','ativo')) t(n,nome,papel,sit);
insert into privado.voluntarios (perfil_id, contato, registro, cidade, uf, experiencia, disponibilidade, vinculos, limite_casos, registro_em, entrevista_em, conflito_em, termo_em)
select ('00000000-0000-4000-8000-0000000000' || n)::uuid, 'contato' || n || '@exemplo.invalid', reg, cid, uf, xp, disp, vin, lim, ok, ok, ok, ok from (values
 ('03',null,'Campinas','SP','Escuta em projeto social.','Dias úteis, tarde','Nenhum',0,now()),
 ('04','CRP 00/00001','São Paulo','SP','Atendimento a pessoas em situação de violência.','Seg e qua, noite','Nenhum',2,now()),
 ('05','CRP 00/00002','Recife','PE','Clínica com adultos.','Sábado, manhã','Frequentou o Grupo Exemplo A até 2019.',3,now()),
 ('06','OAB/SP 000001','Santos','SP','Direito do consumidor e penal.','Ter e qui, tarde','Nenhum',2,now()),
 ('07',null,'Curitiba','PR','Comunicação.','Flexível','Nenhum',0,now()),
 ('08','OAB/MG 000002','Belo Horizonte','MG','Direito de família.','Sexta, manhã','Conhece integrantes do Grupo Exemplo B.',2,null),
 ('09','CRP 00/00003','Salvador','BA','Psicologia social.','Noites','Nenhum',1,null),
 ('10','OAB/RJ 000003','Niterói','RJ','Direito penal.','Seg a sex, noite','Nenhum',2,now())) t(n,reg,cid,uf,xp,disp,vin,lim,ok);

insert into privado.casos (id, codigo, sinais, prioridade, confirmada_por, confirmada_em, areas, categorias, uf, resumo_minimo, menor_de_18, criado_em)
select ('00000000-0000-4000-9000-0000000000' || n)::uuid, cod, sin::text[], pri,
  case when pri is not null then '00000000-0000-4000-8000-000000000003'::uuid end,
  case when pri is not null then now() - h * interval '1 hour' + interval '40 minutes' end,
  ar::text[], cat::text[], uf, res, menor, now() - h * interval '1 hour' from (values
 ('01','CS-7F3A91','{ameaca_em_curso}',null,'{psicologia,juridico}','{ameaca,manipulacao}','SP','',false,1),
 ('02','CS-B02E4D','{perda_em_andamento,chantagem}','P1','{juridico,psicologia}','{golpe,ameaca}','RJ','Pessoa adulta relata cobranças que continuam. Busca orientação jurídica e apoio emocional.',false,5),
 ('03','CS-C9D517','{sofrimento_intenso}','P2','{psicologia}','{pressao,manipulacao}','SP','Pessoa adulta pede apoio psicológico após sair de um grupo. Prefere atendimento à noite.',false,9),
 ('04','CS-1E88A6','{}',null,'{juridico}','{golpe}','PE','',false,20),
 ('05','CS-5AC203','{prazo_juridico}','P2','{juridico}','{trabalho}','SP','Pessoa adulta busca orientação sobre trabalho não pago. Há prazo a verificar.',false,30),
 ('06','CS-D47B60','{}','P3','{psicologia}','{nao_sei}','BA','Pessoa adulta quer conversar e entender o que viveu.',false,50),
 ('07','CS-08E9FC','{contato_continuo}',null,'{psicologia}','{pressao}','MG','',true,3)) t(n,cod,sin,pri,ar,cat,uf,res,menor,h);
insert into privado.identidades
select id, 'Apelido fictício ' || right(codigo,2), 'pessoa' || right(id::text,2) || '@exemplo.invalid', 'Só mensagem escrita', 'Depois das 18h' from privado.casos;
insert into privado.consentimentos (caso_id, tipo, concedido) select id, 'apoio', true from privado.casos;
insert into privado.consentimentos (caso_id, tipo, concedido) values ('00000000-0000-4000-9000-000000000002','dossie',true);
insert into privado.encaminhamentos (caso_id, voluntario_id, area, situacao, proposto_por, proposto_em, prazo_em, respondido_em, concordancia_em, concordancia_por) values
 ('00000000-0000-4000-9000-000000000003','00000000-0000-4000-8000-000000000004','psicologia','proposto','00000000-0000-4000-8000-000000000001',now()-interval '2 hours',now()+interval '46 hours',null,null,null),
 ('00000000-0000-4000-9000-000000000005','00000000-0000-4000-8000-000000000006','juridico','aceito','00000000-0000-4000-8000-000000000001',now()-interval '20 hours',now()+interval '28 hours',now()-interval '3 hours',null,null),
 ('00000000-0000-4000-9000-000000000006','00000000-0000-4000-8000-000000000004','psicologia','em_atendimento','00000000-0000-4000-8000-000000000001',now()-interval '40 hours',now()+interval '8 hours',now()-interval '38 hours',now()-interval '30 hours','00000000-0000-4000-8000-000000000003');

-- Casos antigos encerrados, só para as estatísticas.
insert into privado.casos (sinais, prioridade, confirmada_em, areas, categorias, uf, criado_em, encerrado_em)
select case when i%5=0 then '{chantagem}' when i%3=0 then '{sofrimento_intenso}' else '{}' end::text[],
  case when i%5=0 then 'P1' when i%3=0 then 'P2' else 'P3' end, d + (i%9) * interval '1 hour', '{psicologia}',
  case when i%4=0 then '{golpe,pressao}' when i%4=1 then '{pressao}' when i%4=2 then '{manipulacao,golpe}' else '{ameaca}' end::text[],
  case when i%2=0 then 'SP' when i%3=0 then 'RJ' when i%23=0 then 'AC' else 'MG' end, d, d + interval '10 days'
from (select i, date_trunc('month', now()) - ((i%4)*30 + 15) * interval '1 day' d from generate_series(1,64) i) t;

-- Portal público aberto só na demonstração.
update privado.configuracao set revisao_juridica_em = current_date, revisao_psicologica_em = current_date, revisao_seguranca_em = current_date;
update privado.casos set origem = 'relato' where id = '00000000-0000-4000-9000-000000000002';
insert into privado.relatos (caso_id, quem, texto, detalhes) values ('00000000-0000-4000-9000-000000000002', 'vitima',
  'Relato inventado para demonstração. Paguei por um serviço, e depois passaram a cobrar mais, dizendo que algo ruim aconteceria se eu parasse.',
  '{"valor":"R$ 1.000 (fictício)","pagamento":"Pix","provas":"Mensagens e comprovantes"}');
insert into privado.mensagens (caso_id, autor, tipo, texto) values
  ('00000000-0000-4000-9000-000000000002', 'pessoa', 'adendo', 'Texto fictício: lembrei que guardei os áudios.');
update privado.configuracao set telegram_chat = '1', telegram_nome = 'Grupo fictício', alerta_testado_em = now(), rotina_em = now() + interval '1 day',
  revisao_juridica_por = 'Advogada Fictícia', revisao_psicologica_por = 'Psicóloga Fictícia', revisao_seguranca_por = 'Pessoa Fictícia';

-- Área jurídica: nomes, grupos e lugares inventados.
insert into privado.autorizados_dossie (perfil_id, por) values ('00000000-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000001');
insert into privado.casos (id, codigo, origem, sinais, prioridade, areas, categorias, uf, criado_em) select ('00000000-0000-4000-9000-0000000000' || n)::uuid, cod, 'relato', '{}', 'P3', '{juridico}', cat::text[], 'SP', now() - d * interval '1 hour' from (values
 ('08','CS-A4417E','{golpe}',70), ('09','CS-3D90AA','{golpe,manipulacao}',60), ('10','CS-E55B02','{pressao}',55)) t(n,cod,cat,d);
insert into privado.relatos (caso_id, quem, texto, detalhes) values
 ('00000000-0000-4000-9000-000000000008','vitima','Texto inventado: fiz três pagamentos por um resultado prometido.','{"onde":"Cidade Exemplo","quando":"Março de 2026","provas":"Comprovantes (fictício)"}'),
 ('00000000-0000-4000-9000-000000000009','vitima','Texto inventado: disseram que eu sofreria se parasse de pagar.','{"onde":"Cidade Exemplo","quando":"Maio de 2026"}'),
 ('00000000-0000-4000-9000-000000000010','vitima','Texto inventado, sem autorização para dossiê.','{}');
insert into privado.apontados (caso_id, nome, redes, grupo) values
 ('00000000-0000-4000-9000-000000000002','Beltrana Fictícia','','Grupo Exemplo B'),
 ('00000000-0000-4000-9000-000000000008','Fulano Inventado','@fulano.inventado','Grupo Exemplo A'),
 ('00000000-0000-4000-9000-000000000009','Fulano','https://rede.invalid/fulano.inventado','grupo exemplo a'),
 ('00000000-0000-4000-9000-000000000010','Sicrano Imaginário','','Grupo Exemplo A');
insert into privado.identidades select id, 'Apelido fictício ' || right(codigo,2), 'pessoa' || right(id::text,2) || '@exemplo.invalid', '', '' from privado.casos where codigo in ('CS-A4417E','CS-3D90AA','CS-E55B02');
insert into privado.consentimentos (caso_id, tipo, concedido) select id, t, not (t = 'dossie' and codigo = 'CS-E55B02') from privado.casos, unnest(array['apoio','dossie']) t where codigo in ('CS-A4417E','CS-3D90AA','CS-E55B02');
