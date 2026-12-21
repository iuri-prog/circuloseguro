-- Círculo Seguro: portal público (pedido de ajuda, relato e acompanhamento por código)
--
--  * Quem não entrou só chama as funções public.pub_*. Nenhuma devolve o relato nem o contato.
--  * O portal nasce FECHADO. Só aceita envios com as três revisões registradas e
--    ao menos duas pessoas ativas na coordenação.
--  * O código de acompanhamento é guardado só como hash: ninguém consegue recuperá-lo.

-- ───────────── Tabelas ─────────────

create table privado.configuracao (
  unica                  boolean primary key default true check (unica),
  revisao_juridica_em    date,
  revisao_psicologica_em date,
  revisao_seguranca_em   date
);
insert into privado.configuracao default values;

alter table privado.casos
  add column origem  text not null default 'ajuda' check (origem in ('ajuda','relato')),
  add column anonimo boolean not null default false;

-- "Não sei" se estou em perigo também é alerta P0, até alguém conferir.
alter table privado.casos drop constraint casos_sinais_check;
alter table privado.casos add constraint casos_sinais_check check (sinais <@ array[
  'risco_imediato','perigo_incerto','risco_a_vida','ameaca_em_curso','agressao_em_curso','carcere',
  'violencia_sexual_recente','contato_continuo','chantagem','perseguicao','perda_em_andamento',
  'sofrimento_intenso','prazo_juridico']);
create or replace function privado.prioridade_por_sinais(s text[]) returns text
language sql immutable set search_path = '' as $$
  select case
    when s && array['risco_imediato','perigo_incerto','risco_a_vida','ameaca_em_curso','agressao_em_curso','carcere'] then 'P0'
    when s && array['violencia_sexual_recente','contato_continuo','chantagem','perseguicao','perda_em_andamento'] then 'P1'
    when s && array['sofrimento_intenso','prazo_juridico'] then 'P2'
    else 'P3' end
$$;

create table privado.acompanhamento (
  caso_id uuid primary key references privado.casos (id) on delete cascade,
  hash    bytea not null unique
);

-- Relato original: nunca muda. Correções entram como mensagem do tipo "adendo".
create table privado.relatos (
  caso_id   uuid primary key references privado.casos (id) on delete cascade,
  quem      text not null check (quem in ('vitima','testemunha','terceiro')),
  texto     text not null default '',
  detalhes  jsonb not null default '{}',
  criado_em timestamptz not null default now()
);
create function privado.relato_imutavel() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'O relato original não pode ser alterado.' using errcode = '42501';
end $$;
create trigger relato_imutavel before update or truncate on privado.relatos
  for each statement execute function privado.relato_imutavel();

-- Separado do relato: será lido só pelo jurídico autorizado (etapa 5). Ainda não há função de leitura.
create table privado.apontados (
  caso_id uuid primary key references privado.casos (id) on delete cascade,
  nome    text not null default '',
  redes   text not null default '',
  grupo   text not null default '',
  funcao  text not null default ''
);

create table privado.mensagens (
  id        bigint generated always as identity primary key,
  caso_id   uuid not null references privado.casos (id) on delete cascade,
  autor     text not null check (autor in ('equipe','pessoa')),
  tipo      text not null default 'mensagem' check (tipo in ('mensagem','adendo','pedido_dados')),
  texto     text not null check (length(texto) between 1 and 5000),
  perfil_id uuid references privado.perfis (id),
  em        timestamptz not null default now()
);
create index on privado.mensagens (caso_id, id);

alter table privado.configuracao   enable row level security;
alter table privado.acompanhamento enable row level security;
alter table privado.relatos        enable row level security;
alter table privado.apontados      enable row level security;
alter table privado.mensagens      enable row level security;

-- ───────────── Pessoa apontada que faz parte da equipe ─────────────

-- Sem autor = marcado pelo sistema.
alter table privado.impedimentos alter column criado_por drop not null;

create function privado.palavras(t text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct p), '{}') from regexp_split_to_table(
    translate(lower(coalesce(t, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'), '[^a-z0-9]+') p
  where length(p) > 2 and p not in ('dos','das')
$$;

-- Na dúvida, impede: outra pessoa da coordenação pode desfazer.
create function privado.parece_ser(p_equipe text, p_nome text, p_redes text, p_texto text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  e text[] := privado.palavras(p_equipe);
  n text[] := privado.palavras(p_nome);
  r text[] := privado.palavras(p_redes);
  t text[] := privado.palavras(p_texto);
  em_nome int; em_redes int; em_texto int;
begin
  if cardinality(e) = 0 then return false; end if;
  select count(*) filter (where x = any (n)), count(*) filter (where x = any (r)), count(*) filter (where x = any (t))
    into em_nome, em_redes, em_texto from unnest(e) x;
  return (cardinality(n) > 0 and em_nome >= least(2, cardinality(e), cardinality(n)))
      or em_redes >= least(2, cardinality(e))
      or (cardinality(e) >= 2 and em_texto = cardinality(e));
end $$;

create function privado.impedir_apontados(p_caso uuid, p_perfil uuid) returns void
language sql security definer set search_path = '' as $$
  with novos as (
    insert into privado.impedimentos (caso_id, perfil_id)
    select r.caso_id, p.id
    from privado.relatos r
      left join privado.apontados a on a.caso_id = r.caso_id
      cross join privado.perfis p
    where (p_caso is null or r.caso_id = p_caso) and (p_perfil is null or p.id = p_perfil)
      and privado.parece_ser(p.nome, a.nome, a.redes, r.texto)
    on conflict do nothing returning caso_id, perfil_id)
  insert into privado.acessos (acao, caso_id, alvo_id) select 'impedimento_automatico', caso_id, perfil_id from novos;
$$;

-- Quem entra na equipe depois, ou muda de nome, também é conferido antes de ver qualquer caso.
create function privado.conferir_perfil() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao = 'ativo' and (tg_op = 'INSERT' or old.situacao <> 'ativo' or old.nome <> new.nome) then
    perform privado.impedir_apontados(null, new.id);
  end if;
  return null;
end $$;
create trigger conferir_perfil after insert or update on privado.perfis
  for each row execute function privado.conferir_perfil();

-- ───────────── Apoio às funções públicas ─────────────

create function privado.aberto() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.configuracao where revisao_juridica_em <= current_date
                   and revisao_psicologica_em <= current_date and revisao_seguranca_em <= current_date)
     and (select count(*) from privado.perfis where papel = 'coordenacao' and situacao = 'ativo') >= 2
$$;

create function privado.exigir_aberto() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.aberto() then
    raise exception 'O portal ainda não está recebendo pedidos.' using errcode = '22023';
  end if;
end $$;

-- Texto limpo; recusa em vez de cortar, para ninguém perder o que escreveu.
create function privado.texto(v text, maximo int) returns text
language plpgsql immutable set search_path = '' as $$
begin
  if length(v) > maximo then
    raise exception 'Um dos textos passou do limite de % letras. Divida em partes: você pode acrescentar mais depois, com seu código.', maximo
      using errcode = '22023';
  end if;
  return trim(coalesce(v, ''));
end $$;

create function privado.hash_codigo(p text) returns bytea
language sql immutable set search_path = '' as $$
  select sha256(convert_to(translate(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), 'OIL', '011'), 'UTF8'))
$$;

-- 16 letras de um alfabeto de 32 (80 bits): inviável de adivinhar. Sem O, I, L e U, que confundem.
create function privado.novo_codigo(p_caso uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  acaso bytea := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
  c text := '';
begin
  for i in 0..15 loop
    c := c || substr('0123456789ABCDEFGHJKMNPQRSTVWXYZ', get_byte(acaso, i) % 32 + 1, 1);
  end loop;
  insert into privado.acompanhamento values (p_caso, privado.hash_codigo(c));
  return regexp_replace(c, '(.{4})(.{4})(.{4})(.{4})', '\1-\2-\3-\4');
end $$;

create function privado.caso_do_codigo(p_codigo text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid;
begin
  select caso_id into v from privado.acompanhamento where hash = privado.hash_codigo(p_codigo);
  if v is null then
    raise exception 'Código não encontrado. Confira as letras e os números.' using errcode = 'P0002';
  end if;
  return v;
end $$;

create function privado.guardar_contato(p_caso uuid, p_apelido text, p_contato text, p_forma text, p_horario text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if length(trim(coalesce(p_contato, ''))) < 5 then
    raise exception 'Informe um contato seguro, com pelo menos 5 letras ou números.' using errcode = '22023';
  end if;
  insert into privado.identidades values (p_caso, coalesce(nullif(privado.texto(p_apelido, 120), ''), 'Não informou'),
    privado.texto(p_contato, 160), privado.texto(p_forma, 80), privado.texto(p_horario, 200));
end $$;

-- ───────────── Funções públicas ─────────────

create function public.pub_aberto() returns boolean
language sql stable security definer set search_path = '' as $$ select privado.aberto() $$;

create function public.pub_pedir_ajuda(p_perigo text, p_menor boolean, p_ajuda text, p_apelido text, p_contato text,
  p_forma text, p_horario text, p_autoriza boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform privado.exigir_aberto();
  if p_autoriza is not true then
    raise exception 'Precisamos da sua autorização para guardar o contato e falar com você.' using errcode = '22023';
  end if;
  if p_menor is null or p_perigo is null or p_perigo not in ('sim','nao','nao_sei') then
    raise exception 'Responda as duas primeiras perguntas.' using errcode = '22023';
  end if;
  insert into privado.casos (sinais, menor_de_18, areas) values (
    case p_perigo when 'sim' then '{risco_imediato}' when 'nao_sei' then '{perigo_incerto}' else '{}' end::text[], p_menor,
    case p_ajuda when 'psicologia' then '{psicologia}' when 'juridico' then '{juridico}' else '{psicologia,juridico}' end::text[])
  returning id into v;
  perform privado.guardar_contato(v, p_apelido, p_contato, p_forma, p_horario);
  insert into privado.consentimentos (caso_id, tipo, concedido) values (v, 'apoio', true);
  return privado.novo_codigo(v);
end $$;

create function public.pub_enviar_relato(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  v_quem text := p ->> 'quem';
  v_anonimo boolean := coalesce((p ->> 'anonimo')::boolean, true);
  v_sinais text[] := array(select distinct jsonb_array_elements_text(coalesce(p -> 'sinais', '[]')));
  v_tipos text[] := array(select distinct jsonb_array_elements_text(coalesce(p -> 'categorias', '[]')));
  v_texto text := privado.texto(p ->> 'texto', 20000);
  d jsonb := '{}';
  k text;
begin
  perform privado.exigir_aberto();
  -- Só abre para quem declarou ter 18 anos ou mais.
  if (p ->> 'menor')::boolean is distinct from false then
    raise exception 'O relato é só para maiores de 18 anos.' using errcode = '22023';
  end if;
  if v_quem is null or v_quem not in ('vitima','testemunha','terceiro') then
    raise exception 'Diga se você viveu, viu ou está contando por outra pessoa.' using errcode = '22023';
  end if;
  if v_texto = '' and cardinality(v_sinais) = 0 and cardinality(v_tipos) = 0 then
    raise exception 'Marque ao menos uma opção ou escreva algo antes de enviar.' using errcode = '22023';
  end if;
  foreach k in array array['quando','onde','testemunhas','bo','provas','valor','datas','pagamento','prometido','comprovantes'] loop
    if privado.texto(p ->> k, 1000) <> '' then d := d || jsonb_build_object(k, trim(p ->> k)); end if;
  end loop;

  insert into privado.casos (origem, anonimo, sinais, categorias, areas)
  values ('relato', v_anonimo, v_sinais, v_tipos, '{psicologia,juridico}') returning id into v;
  if not v_anonimo then
    perform privado.guardar_contato(v, p ->> 'apelido', p ->> 'contato', p ->> 'forma', p ->> 'horario');
  end if;
  insert into privado.relatos (caso_id, quem, texto, detalhes) values (v, v_quem, v_texto, d);
  if privado.texto(p ->> 'ap_nome', 200) || privado.texto(p ->> 'ap_redes', 1000)
     || privado.texto(p ->> 'ap_grupo', 200) || privado.texto(p ->> 'ap_funcao', 200) <> '' then
    insert into privado.apontados values (v, privado.texto(p ->> 'ap_nome', 200), privado.texto(p ->> 'ap_redes', 1000),
      privado.texto(p ->> 'ap_grupo', 200), privado.texto(p ->> 'ap_funcao', 200));
  end if;
  -- Só a própria vítima autoriza dossiê e conteúdo público.
  insert into privado.consentimentos (caso_id, tipo, concedido) values
    (v, 'apoio',   coalesce((p ->> 'apoio')::boolean, false)),
    (v, 'dossie',  v_quem = 'vitima' and coalesce((p ->> 'dossie')::boolean, false)),
    (v, 'publico', v_quem = 'vitima' and coalesce((p ->> 'publico')::boolean, false));
  perform privado.impedir_apontados(v, null);
  return privado.novo_codigo(v);
end $$;

-- Quem tiver o código lê só mensagens e autorizações. O relato e o contato nunca voltam para a tela.
create function public.pub_acompanhar(p_codigo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := privado.caso_do_codigo(p_codigo);
begin
  return (select jsonb_build_object('origem', c.origem, 'recebido_em', c.criado_em, 'encerrado', c.encerrado_em is not null,
      'pode_dossie', coalesce(r.quem = 'vitima', false),
      'apoio', privado.consentiu(v, 'apoio'), 'dossie', privado.consentiu(v, 'dossie'), 'publico', privado.consentiu(v, 'publico'),
      'mensagens', coalesce((select jsonb_agg(jsonb_build_object('autor', m.autor, 'tipo', m.tipo, 'texto',
          case when m.autor = 'equipe' then m.texto end, 'em', m.em) order by m.id) from privado.mensagens m where m.caso_id = v), '[]'))
    from privado.casos c left join privado.relatos r on r.caso_id = c.id where c.id = v);
end $$;

create function public.pub_escrever(p_codigo text, p_tipo text, p_texto text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := privado.caso_do_codigo(p_codigo);
begin
  if p_tipo is null or p_tipo not in ('mensagem','adendo','pedido_dados') or privado.texto(p_texto, 5000) = '' then
    raise exception 'Escreva algo antes de enviar.' using errcode = '22023';
  end if;
  -- Trava o caso para o limite valer também com envios simultâneos.
  perform 1 from privado.casos where id = v for update;
  if (select count(*) from privado.mensagens where caso_id = v and autor = 'pessoa' and em > now() - interval '1 day') >= 30 then
    raise exception 'Você já enviou muitas mensagens hoje. Tente de novo amanhã. Em perigo, ligue 190.' using errcode = '22023';
  end if;
  insert into privado.mensagens (caso_id, autor, tipo, texto) values (v, 'pessoa', p_tipo, trim(p_texto));
end $$;

create function public.pub_autorizar(p_codigo text, p_tipo text, p_concede boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := privado.caso_do_codigo(p_codigo);
begin
  perform 1 from privado.casos where id = v for update;
  if p_concede is null or p_tipo is null or p_tipo not in ('apoio','dossie','publico') then
    raise exception 'Escolha uma autorização.' using errcode = '22023';
  end if;
  if p_concede and p_tipo <> 'apoio' and not exists (select 1 from privado.relatos where caso_id = v and quem = 'vitima') then
    raise exception 'Só a pessoa que viveu a situação pode dar esta autorização.' using errcode = '22023';
  end if;
  if privado.consentiu(v, p_tipo) = p_concede then return; end if;
  insert into privado.consentimentos (caso_id, tipo, concedido) values (v, p_tipo, p_concede);
  insert into privado.acessos (acao, caso_id, detalhe)
  values (case when p_concede then 'autorizacao_dada' else 'autorizacao_retirada' end, v, p_tipo);
end $$;

-- ───────────── Equipe: ler relato e responder ─────────────

create function public.cs_relato(p_caso uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao','triagem');
begin
  perform privado.abrir_caso(p_caso, eu);
  perform privado.registrar('relato_lido', p_caso);
  return jsonb_build_object(
    'relato', (select jsonb_build_object('quem', quem, 'texto', texto, 'detalhes', detalhes, 'criado_em', criado_em)
               from privado.relatos where caso_id = p_caso),
    'tem_apontado', exists (select 1 from privado.apontados where caso_id = p_caso),
    'mensagens', coalesce((select jsonb_agg(jsonb_build_object('autor', m.autor, 'tipo', m.tipo, 'texto', m.texto, 'em', m.em,
        'quem', p.nome) order by m.id) from privado.mensagens m left join privado.perfis p on p.id = m.perfil_id
        where m.caso_id = p_caso), '[]'));
end $$;

create function public.cs_enviar_mensagem(p_caso uuid, p_texto text) returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao','triagem');
begin
  perform privado.abrir_caso(p_caso, eu);
  if privado.texto(p_texto, 5000) = '' then
    raise exception 'Escreva algo antes de enviar.' using errcode = '22023';
  end if;
  insert into privado.mensagens (caso_id, autor, texto, perfil_id) values (p_caso, 'equipe', trim(p_texto), eu);
  perform privado.registrar('mensagem_enviada', p_caso);
end $$;

-- ───────────── Permissões ─────────────

revoke all on all tables in schema privado from public, anon, authenticated;
revoke all on all functions in schema privado from public, anon, authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as nome, p.proname like 'pub\_%' as publica from pg_catalog.pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and (p.proname like 'pub\_%' or p.proname in ('cs_relato','cs_enviar_mensagem')) loop
    execute format('revoke all on function %s from public, anon', f.nome);
    execute format('grant execute on function %s to authenticated', f.nome);
    if f.publica then execute format('grant execute on function %s to anon', f.nome); end if;
  end loop;
end $$;
