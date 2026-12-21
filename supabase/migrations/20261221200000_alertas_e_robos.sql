-- Círculo Seguro: alerta P0 pelo Telegram, proteção contra robôs e tela de situação
--
--  * O aviso nunca leva dado do caso: só "Há um alerta no portal da equipe."
--  * O token do bot fica no cofre do Supabase (Vault), com o nome telegram_token.
--  * O portal público só abre com o alerta testado e a rotina automática funcionando.
--  * Contra robôs: quem envia precisa resolver uma conta no próprio aparelho.
--    Sem serviço de terceiros, sem cookie e sem guardar endereço IP.

alter table privado.configuracao
  add column revisao_juridica_por    text,
  add column revisao_psicologica_por text,
  add column revisao_seguranca_por   text,
  add column segredo          bytea not null default sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid())),
  add column rotina_em        timestamptz,
  add column telegram_chat    text,
  add column telegram_nome    text,
  add column telegram_codigo  text,
  add column telegram_codigo_em timestamptz,
  add column telegram_busca   bigint,
  add column alerta_testado_em timestamptz,
  add column aviso_em         timestamptz,
  add column aviso_pedido     bigint;

-- ───────────── Proteção contra robôs ─────────────

create table privado.provas_usadas (
  sorteio text primary key,
  em      timestamptz not null default now()
);
alter table privado.provas_usadas enable row level security;

create function privado.assinar(t text) returns text
language sql stable security definer set search_path = '' as $$
  select encode(sha256(segredo || convert_to(t, 'UTF8')), 'hex') from privado.configuracao
$$;

-- Fica mais difícil quando chegam muitos pedidos na mesma hora, em vez de barrar alguém.
create function public.pub_desafio() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  recentes int;
  t text;
begin
  select count(*) into recentes from privado.casos where criado_em > now() - interval '1 hour';
  t := floor(extract(epoch from now()))::bigint || '.' || replace(gen_random_uuid()::text, '-', '') || '.'
       || least(21, 16 + floor(log(2, 1 + recentes / 20.0)))::int;
  return t || '.' || privado.assinar(t);
end $$;

create function privado.conferir_prova(p text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m text[] := regexp_match(coalesce(p, ''), '^((\d{10})\.([0-9a-f]{32})\.(\d{1,2}))\.([0-9a-f]{64}):(\d{1,12})$');
  h bytea;
  bits int;
begin
  if m is null or m[5] <> privado.assinar(m[1])
     or to_timestamp(m[2]::bigint) not between now() - interval '30 minutes' and now() + interval '1 minute' then
    raise exception 'O envio demorou demais. O que você escreveu continua aqui: tente enviar de novo.' using errcode = '22023';
  end if;
  h := sha256(convert_to(p, 'UTF8'));
  bits := m[4]::int;
  if ((get_byte(h, 0) << 16) | (get_byte(h, 1) << 8) | get_byte(h, 2)) >> (24 - bits) <> 0 then
    raise exception 'O envio não pôde ser conferido. Tente enviar de novo.' using errcode = '22023';
  end if;
  insert into privado.provas_usadas (sorteio) values (m[3]) on conflict do nothing;
  if not found then
    raise exception 'Este envio já foi recebido.' using errcode = '22023';
  end if;
end $$;

-- As funções de envio passam para dentro; por fora fica uma porta que confere a prova.
alter function public.pub_pedir_ajuda(text, boolean, text, text, text, text, text, boolean) set schema privado;
alter function privado.pub_pedir_ajuda(text, boolean, text, text, text, text, text, boolean) rename to pedir_ajuda;
alter function public.pub_enviar_relato(jsonb) set schema privado;
alter function privado.pub_enviar_relato(jsonb) rename to enviar_relato;

create function public.pub_pedir_ajuda(p_perigo text, p_menor boolean, p_ajuda text, p_apelido text, p_contato text,
  p_forma text, p_horario text, p_autoriza boolean, p_prova text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_aberto();
  perform privado.conferir_prova(p_prova);
  return privado.pedir_ajuda(p_perigo, p_menor, p_ajuda, p_apelido, p_contato, p_forma, p_horario, p_autoriza);
end $$;

create function public.pub_enviar_relato(p jsonb, p_prova text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_aberto();
  perform privado.conferir_prova(p_prova);
  return privado.enviar_relato(p);
end $$;

-- ───────────── Alerta P0 ─────────────

create function privado.telegram_token() returns text
language sql stable security definer set search_path = '' as $$
  select nullif(trim(decrypted_secret), '') from vault.decrypted_secrets where name = 'telegram_token' limit 1
$$;

create function privado.telegram_enviar(p_texto text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := privado.telegram_token();
  v_chat text;
begin
  select telegram_chat into v_chat from privado.configuracao;
  if v_token is null or v_chat is null then return null; end if;
  return net.http_post(url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body := jsonb_build_object('chat_id', v_chat, 'text', p_texto));
end $$;

create function privado.avisar_p0() returns void
language plpgsql security definer set search_path = '' as $$
declare
  c privado.configuracao;
  novo timestamptz;
  situacao int;
  pausa interval;
begin
  select * into c from privado.configuracao for update;
  -- O último aviso chegou? Se falhou, tenta de novo já.
  if c.aviso_pedido is not null then
    select status_code into situacao from net._http_response where id = c.aviso_pedido;
    if situacao between 200 and 299 then
      update privado.configuracao set aviso_pedido = null;
    elsif found or c.aviso_em < now() - interval '2 minutes' then
      update privado.configuracao set aviso_pedido = null, aviso_em = null;
      c.aviso_em := null;
    end if;
  end if;
  select max(criado_em) into novo from privado.casos
    where encerrado_em is null and p0_assumido_em is null and coalesce(prioridade, prioridade_sugerida) = 'P0';
  if novo is null then return; end if;
  -- Avisa na hora, repete a cada 15 minutos nas primeiras 2 horas e depois a cada hora, até alguém assumir.
  pausa := case when novo > now() - interval '2 hours' then interval '15 minutes' else interval '1 hour' end;
  if c.aviso_em is null or novo > c.aviso_em or c.aviso_em < now() - pausa then
    update privado.configuracao set aviso_em = now(),
      aviso_pedido = privado.telegram_enviar('Há um alerta no portal da equipe. Entre para ver.');
  end if;
end $$;

-- Roda a cada minuto pelo agendador do banco.
create function privado.rotina() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update privado.configuracao set rotina_em = now();
  perform privado.expirar();
  delete from privado.provas_usadas where em < now() - interval '1 hour';
  perform privado.avisar_p0();
end $$;

create or replace function privado.aberto() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.configuracao where revisao_juridica_em <= current_date
                   and revisao_psicologica_em <= current_date and revisao_seguranca_em <= current_date
                   and alerta_testado_em is not null and telegram_chat is not null
                   and rotina_em > now() - interval '15 minutes')
     and (select count(*) from privado.perfis where papel = 'coordenacao' and situacao = 'ativo') >= 2
$$;

-- ───────────── Tela "Situação" (coordenação) ─────────────

create function public.cs_situacao() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  return (select jsonb_build_object('aberto', privado.aberto(),
      'coordenadores', (select count(*) from privado.perfis where papel = 'coordenacao' and situacao = 'ativo'),
      'rotina_ok', coalesce(rotina_em > now() - interval '15 minutes', false),
      'token_ok', privado.telegram_token() is not null, 'telegram', telegram_nome, 'alerta_testado_em', alerta_testado_em,
      'revisoes', jsonb_build_object(
        'juridica', jsonb_build_object('em', revisao_juridica_em, 'por', revisao_juridica_por),
        'psicologica', jsonb_build_object('em', revisao_psicologica_em, 'por', revisao_psicologica_por),
        'seguranca', jsonb_build_object('em', revisao_seguranca_em, 'por', revisao_seguranca_por)))
    from privado.configuracao);
end $$;

-- Nome vazio desfaz a revisão, e o portal fecha na hora.
create function public.cs_registrar_revisao(p_tipo text, p_por text) returns void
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
    when 'juridica'    then update privado.configuracao set revisao_juridica_em = dia, revisao_juridica_por = quem;
    when 'psicologica' then update privado.configuracao set revisao_psicologica_em = dia, revisao_psicologica_por = quem;
    when 'seguranca'   then update privado.configuracao set revisao_seguranca_em = dia, revisao_seguranca_por = quem;
    else raise exception 'Revisão desconhecida.' using errcode = '22023';
  end case;
  perform privado.registrar(case when quem is null then 'revisao_desfeita' else 'revisao_registrada' end, null, null, p_tipo);
end $$;

-- O código prova que a conversa é nossa: qualquer pessoa pode escrever para um bot.
create function public.cs_telegram_codigo() returns text
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  v text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
begin
  if privado.telegram_token() is null then
    raise exception 'Primeiro guarde o token do bot no cofre do Supabase, com o nome telegram_token.' using errcode = '22023';
  end if;
  update privado.configuracao set telegram_codigo = v, telegram_codigo_em = now(), telegram_busca = null;
  return v;
end $$;

-- Chamada algumas vezes seguidas pela tela: pergunta ao Telegram e, na volta, lê a resposta.
create function public.cs_telegram_procurar() returns text
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  c privado.configuracao;
  resposta record;
  conversa jsonb;
begin
  select * into c from privado.configuracao for update;
  if c.telegram_codigo is null or c.telegram_codigo_em < now() - interval '15 minutes' then
    raise exception 'O código venceu. Gere outro.' using errcode = '22023';
  end if;
  if c.telegram_busca is not null then
    select status_code, content into resposta from net._http_response where id = c.telegram_busca;
    if not found then return null; end if;
    if resposta.status_code is distinct from 200 then
      update privado.configuracao set telegram_busca = null;
      raise exception 'O Telegram recusou o token. Confira se ele foi copiado inteiro para o cofre.' using errcode = '22023';
    end if;
    select x -> 'message' -> 'chat' into conversa from jsonb_array_elements(resposta.content::jsonb -> 'result') x
      where x -> 'message' ->> 'text' like '/ligar%' || c.telegram_codigo || '%' limit 1;
    if conversa is not null then
      update privado.configuracao set telegram_chat = conversa ->> 'id', telegram_codigo = null, telegram_busca = null, alerta_testado_em = null,
        telegram_nome = left(coalesce(conversa ->> 'title', conversa ->> 'first_name', 'Conversa'), 80);
      perform privado.registrar('telegram_ligado');
      return (select telegram_nome from privado.configuracao);
    end if;
  end if;
  update privado.configuracao set telegram_busca =
    net.http_get(url := 'https://api.telegram.org/bot' || privado.telegram_token() || '/getUpdates');
  return null;
end $$;

create function public.cs_testar_alerta() returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  if privado.telegram_enviar('Teste: os alertas do portal da equipe chegam por aqui.') is null then
    raise exception 'Ligue o Telegram antes de testar.' using errcode = '22023';
  end if;
  perform privado.registrar('alerta_teste');
end $$;

create function public.cs_confirmar_alerta() returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  if not exists (select 1 from privado.configuracao where telegram_chat is not null) then
    raise exception 'Ligue o Telegram antes de confirmar.' using errcode = '22023';
  end if;
  update privado.configuracao set alerta_testado_em = now();
  perform privado.registrar('alerta_confirmado');
end $$;

-- ───────────── Permissões ─────────────

revoke all on all tables in schema privado from public, anon, authenticated;
revoke all on all functions in schema privado from public, anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as nome, p.proname like 'pub\_%' as publica from pg_catalog.pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('pub_desafio','pub_pedir_ajuda','pub_enviar_relato','cs_situacao','cs_registrar_revisao',
                               'cs_telegram_codigo','cs_telegram_procurar','cs_testar_alerta','cs_confirmar_alerta') loop
    execute format('revoke all on function %s from public, anon', f.nome);
    execute format('grant execute on function %s to authenticated', f.nome);
    if f.publica then execute format('grant execute on function %s to anon', f.nome); end if;
  end loop;
end $$;

-- ───────────── Agendador (só existe no Supabase; os testes chamam a rotina direto) ─────────────

do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('circulo-seguro-rotina', '* * * * *', 'select privado.rotina()');
  end if;
end $$;
