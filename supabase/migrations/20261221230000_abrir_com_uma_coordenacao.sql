-- Círculo Seguro: o portal abre com uma só pessoa na coordenação (decisão do responsável).
-- Risco aceito: se um relato citar essa pessoa, ela fica impedida e ninguém da coordenação vê o caso.

create or replace function privado.aberto() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.configuracao where revisao_juridica_em <= current_date
                   and revisao_psicologica_em <= current_date and revisao_seguranca_em <= current_date
                   and rotina_em > now() - interval '15 minutes')
     and exists (select 1 from privado.perfis where papel = 'coordenacao' and situacao = 'ativo')
$$;
