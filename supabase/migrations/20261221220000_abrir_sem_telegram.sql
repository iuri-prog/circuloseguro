-- Círculo Seguro: o portal público abre sem o alerta pelo Telegram (decisão do responsável).
-- Continua exigindo: revisões registradas, verificação automática funcionando e duas pessoas na coordenação.
-- Sem o Telegram, ninguém é avisado de um P0: ele aparece no topo da fila quando alguém da coordenação entrar.
-- As funções do Telegram ficam paradas; sem conversa ligada, o banco não manda nada.

create or replace function privado.aberto() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.configuracao where revisao_juridica_em <= current_date
                   and revisao_psicologica_em <= current_date and revisao_seguranca_em <= current_date
                   and rotina_em > now() - interval '15 minutes')
     and (select count(*) from privado.perfis where papel = 'coordenacao' and situacao = 'ativo') >= 2
$$;
