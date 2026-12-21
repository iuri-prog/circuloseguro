-- Círculo Seguro: cada pedido de ajuda e cada relato recebido entra no registro de acessos,
-- que não pode ser alterado nem apagado. Só a ação e o caso: nenhum dado da pessoa nem do relato.
-- Esse registro fica mesmo depois de excluir os dados do caso. [VALIDAR COM ADVOGADA] prazo de guarda do registro.

create function privado.registrar_chegada() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into privado.acessos (acao, caso_id)
  values (case new.origem when 'relato' then 'relato_recebido' else 'pedido_recebido' end, new.id);
  return null;
end $$;
revoke all on function privado.registrar_chegada() from public;

create trigger registrar_chegada after insert on privado.casos
  for each row execute function privado.registrar_chegada();
