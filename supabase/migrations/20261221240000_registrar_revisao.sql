-- Círculo Seguro: conserta o registro das revisões no Supabase.
-- O Supabase recusa, vindo do site, uma alteração sem WHERE ("UPDATE requires a WHERE clause").
-- A configuração tem uma linha só; "where true" deixa isso explícito.

create or replace function public.cs_registrar_revisao(p_tipo text, p_por text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  quem text := nullif(privado.texto(p_por, 160), '');
  dia date := case when quem is not null then current_date end;
begin
  if quem is not null and length(quem) < 5 then
    raise exception 'Escreva o nome e o registro de quem fez a revisão.' using errcode = '22023';
  end if;
  case p_tipo
    when 'juridica'    then update privado.configuracao set revisao_juridica_em = dia, revisao_juridica_por = quem where true;
    when 'psicologica' then update privado.configuracao set revisao_psicologica_em = dia, revisao_psicologica_por = quem where true;
    when 'seguranca'   then update privado.configuracao set revisao_seguranca_em = dia, revisao_seguranca_por = quem where true;
    else raise exception 'Revisão desconhecida.' using errcode = '22023';
  end case;
  perform privado.registrar(case when quem is null then 'revisao_desfeita' else 'revisao_registrada' end, null, null, p_tipo);
end $$;
