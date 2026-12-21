-- Círculo Seguro: portal interno (estrutura, permissões e funções)
--
-- Como a proteção funciona:
--  * Nenhuma tabela é acessível pela API: ficam no schema "privado", com RLS ligado,
--    sem políticas e sem GRANT.
--  * O portal só fala com as funções public.cs_*. Cada uma confere no servidor:
--    sessão, segundo fator (aal2), cadastro ativo, perfil e impedimento.
--  * Elas são SECURITY DEFINER de propósito: são a única porta de entrada.
--    O aviso do Supabase Advisor sobre isso é esperado.

create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

-- ───────────── Tabelas ─────────────

create table privado.perfis (
  id          uuid primary key references auth.users (id) on delete restrict,
  nome        text not null check (length(nome) between 2 and 120),
  papel       text not null check (papel in ('coordenacao','triagem','psicologia','juridico','divulgacao')),
  situacao    text not null default 'pendente' check (situacao in ('pendente','ativo','suspenso','recusado')),
  criado_em   timestamptz not null default now()
);

create table privado.voluntarios (
  perfil_id        uuid primary key references privado.perfis (id) on delete cascade,
  contato          text not null check (length(contato) between 5 and 160),
  registro         text check (length(registro) <= 40),
  cidade           text not null check (length(cidade) between 2 and 80),
  uf               char(2) not null check (uf ~ '^[A-Z]{2}$'),
  experiencia      text not null default '' check (length(experiencia) <= 1500),
  disponibilidade  text not null default '' check (length(disponibilidade) <= 400),
  vinculos         text not null check (length(vinculos) between 2 and 1500),
  disponivel       boolean not null default true,
  limite_casos     int not null default 2 check (limite_casos between 0 and 20),
  registro_em      timestamptz, registro_por   uuid references privado.perfis (id),
  entrevista_em    timestamptz, entrevista_por uuid references privado.perfis (id),
  conflito_em      timestamptz, conflito_por   uuid references privado.perfis (id),
  termo_em         timestamptz, termo_por      uuid references privado.perfis (id)
);

-- Regras da fila: P0 a P3 a partir de sinais objetivos. Uma pessoa sempre confirma.
create function privado.prioridade_por_sinais(s text[]) returns text
language sql immutable set search_path = '' as $$
  select case
    when s && array['risco_imediato','risco_a_vida','ameaca_em_curso','agressao_em_curso','carcere'] then 'P0'
    when s && array['violencia_sexual_recente','contato_continuo','chantagem','perseguicao','perda_em_andamento'] then 'P1'
    when s && array['sofrimento_intenso','prazo_juridico'] then 'P2'
    else 'P3' end
$$;

create table privado.casos (
  id                  uuid primary key default gen_random_uuid(),
  -- Código aleatório: não revela ordem nem quantidade de casos.
  codigo              text not null unique default 'CS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6)),
  sinais              text[] not null default '{}' check (sinais <@ array[
                        'risco_imediato','risco_a_vida','ameaca_em_curso','agressao_em_curso','carcere',
                        'violencia_sexual_recente','contato_continuo','chantagem','perseguicao','perda_em_andamento',
                        'sofrimento_intenso','prazo_juridico']),
  prioridade_sugerida text generated always as (privado.prioridade_por_sinais(sinais)) stored,
  prioridade          text check (prioridade in ('P0','P1','P2','P3')),
  confirmada_por      uuid references privado.perfis (id),
  confirmada_em       timestamptz,
  p0_assumido_por     uuid references privado.perfis (id),
  p0_assumido_em      timestamptz,
  menor_de_18         boolean not null default false,
  areas               text[] not null check (cardinality(areas) > 0 and areas <@ array['psicologia','juridico']),
  categorias          text[] not null default '{}' check (categorias <@ array[
                        'sexual','golpe','pressao','manipulacao','ameaca','agressao','trabalho',
                        'exposicao','discriminacao','outro','nao_sei']),
  uf                  char(2) check (uf ~ '^[A-Z]{2}$'),
  resumo_minimo       text not null default '' check (length(resumo_minimo) <= 400),
  encerrado_em        timestamptz,
  criado_em           timestamptz not null default now()
);
create index on privado.casos (criado_em) where encerrado_em is null;

-- Identidade separada do caso. Só sai por funções que registram o acesso.
create table privado.identidades (
  caso_id  uuid primary key references privado.casos (id) on delete cascade,
  apelido  text not null,
  contato  text not null,
  forma    text not null default '',
  horario  text not null default ''
);

-- Histórico: vale sempre a linha mais recente de cada tipo.
create table privado.consentimentos (
  id         bigint generated always as identity primary key,
  caso_id    uuid not null references privado.casos (id) on delete cascade,
  tipo       text not null check (tipo in ('apoio','dossie','publico')),
  concedido  boolean not null,
  em         timestamptz not null default now()
);
create index on privado.consentimentos (caso_id, tipo, id desc);

create table privado.encaminhamentos (
  id               uuid primary key default gen_random_uuid(),
  caso_id          uuid not null references privado.casos (id) on delete cascade,
  voluntario_id    uuid not null references privado.perfis (id),
  area             text not null check (area in ('psicologia','juridico')),
  situacao         text not null default 'proposto' check (situacao in
                     ('proposto','aceito','em_atendimento','recusado','expirado','sem_concordancia','interrompido','concluido')),
  proposto_por     uuid not null references privado.perfis (id),
  proposto_em      timestamptz not null default now(),
  prazo_em         timestamptz not null,
  respondido_em    timestamptz,
  concordancia_por uuid references privado.perfis (id),
  concordancia_em  timestamptz,
  finalizado_em    timestamptz
);
create unique index um_encaminhamento_ativo_por_area on privado.encaminhamentos (caso_id, area)
  where situacao in ('proposto','aceito','em_atendimento');
create index on privado.encaminhamentos (voluntario_id, situacao);

-- Pessoa da equipe citada no caso ou com conflito: o caso deixa de existir para ela.
create table privado.impedimentos (
  caso_id     uuid not null references privado.casos (id) on delete cascade,
  perfil_id   uuid not null references privado.perfis (id) on delete cascade,
  criado_por  uuid not null references privado.perfis (id),
  criado_em   timestamptz not null default now(),
  primary key (caso_id, perfil_id)
);
create index on privado.impedimentos (perfil_id);

create table privado.acessos (
  id         bigint generated always as identity primary key,
  em         timestamptz not null default now(),
  perfil_id  uuid,
  acao       text not null,
  caso_id    uuid,
  alvo_id    uuid,
  detalhe    text not null default ''
);

create function privado.so_acrescenta() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Este registro não pode ser alterado.' using errcode = '42501';
end $$;
create trigger acessos_imutavel before update or delete or truncate on privado.acessos
  for each statement execute function privado.so_acrescenta();

alter table privado.perfis          enable row level security;
alter table privado.voluntarios     enable row level security;
alter table privado.casos           enable row level security;
alter table privado.identidades     enable row level security;
alter table privado.consentimentos  enable row level security;
alter table privado.encaminhamentos enable row level security;
alter table privado.impedimentos    enable row level security;
alter table privado.acessos         enable row level security;

-- ───────────── Verificações internas ─────────────

-- Sessão com segundo fator confirmado.
create function privado.sessao() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Entre novamente com o código de verificação.' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create function privado.exigir(variadic papeis text[]) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid := privado.sessao();
begin
  if not exists (select 1 from privado.perfis p
                 where p.id = v_id and p.situacao = 'ativo' and p.papel = any (papeis)) then
    raise exception 'Seu perfil não tem acesso a esta informação.' using errcode = '42501';
  end if;
  return v_id;
end $$;

create function privado.registrar(p_acao text, p_caso uuid default null, p_alvo uuid default null, p_detalhe text default '')
returns void language sql security definer set search_path = '' as $$
  insert into privado.acessos (perfil_id, acao, caso_id, alvo_id, detalhe)
  values (auth.uid(), p_acao, p_caso, p_alvo, coalesce(p_detalhe, ''));
$$;

create function privado.impedido(p_caso uuid, p_perfil uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.impedimentos i where i.caso_id = p_caso and i.perfil_id = p_perfil)
$$;

-- Trava a linha. A resposta é a mesma para caso inexistente e para impedimento.
create function privado.abrir_caso(p_caso uuid, p_eu uuid) returns privado.casos
language plpgsql security definer set search_path = '' as $$
declare c privado.casos;
begin
  select * into c from privado.casos where id = p_caso for update;
  if c.id is null or privado.impedido(p_caso, p_eu) then
    raise exception 'Caso não encontrado.' using errcode = 'P0002';
  end if;
  return c;
end $$;

create function privado.consentiu(p_caso uuid, p_tipo text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.concedido from privado.consentimentos c
                   where c.caso_id = p_caso and c.tipo = p_tipo order by c.id desc limit 1), false)
$$;

create function privado.carga(p_vol uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from privado.encaminhamentos e
  where e.voluntario_id = p_vol
    and (e.situacao in ('aceito','em_atendimento') or (e.situacao = 'proposto' and e.prazo_em > now()))
$$;

-- Convite sem resposta no prazo volta para a fila.
create function privado.expirar() returns void
language sql security definer set search_path = '' as $$
  with vencidos as (
    update privado.encaminhamentos set situacao = 'expirado', finalizado_em = now()
    where situacao = 'proposto' and prazo_em <= now()
    returning caso_id, voluntario_id)
  insert into privado.acessos (acao, caso_id, alvo_id) select 'convite_expirado', caso_id, voluntario_id from vencidos;
$$;

create function privado.contato(p_caso uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('apelido', apelido, 'contato', contato, 'forma', forma, 'horario', horario)
  from privado.identidades where caso_id = p_caso
$$;

-- ───────────── Cadastro ─────────────

create function public.cs_meu_perfil() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.sessao();
begin
  return (select jsonb_build_object('id', p.id, 'nome', p.nome, 'papel', p.papel, 'situacao', p.situacao,
            'disponivel', v.disponivel, 'limite_casos', v.limite_casos, 'disponibilidade', v.disponibilidade,
            'vinculos', v.vinculos)
          from privado.perfis p left join privado.voluntarios v on v.perfil_id = p.id where p.id = eu);
end $$;

create function public.cs_enviar_cadastro(p_nome text, p_papel text, p_contato text, p_registro text, p_cidade text,
  p_uf text, p_experiencia text, p_disponibilidade text, p_limite int, p_vinculos text) returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.sessao();
begin
  if p_papel is null or p_papel not in ('psicologia','juridico','triagem','divulgacao') then
    raise exception 'Escolha uma área de atuação.' using errcode = '22023';
  end if;
  if p_papel in ('psicologia','juridico') and length(trim(coalesce(p_registro, ''))) < 4 then
    raise exception 'Informe seu CRP ou OAB.' using errcode = '22023';
  end if;
  if exists (select 1 from privado.perfis where id = eu) then
    raise exception 'Seu cadastro já foi enviado.' using errcode = '22023';
  end if;
  insert into privado.perfis (id, nome, papel) values (eu, trim(p_nome), p_papel);
  insert into privado.voluntarios (perfil_id, contato, registro, cidade, uf, experiencia, disponibilidade, limite_casos, vinculos)
  values (eu, trim(p_contato), nullif(trim(p_registro), ''), trim(p_cidade), upper(p_uf),
          coalesce(p_experiencia, ''), coalesce(p_disponibilidade, ''), p_limite, trim(p_vinculos));
  perform privado.registrar('cadastro_enviado', null, eu);
end $$;

-- ───────────── Voluntários ─────────────

create function public.cs_minha_disponibilidade(p_disponivel boolean, p_limite int, p_disponibilidade text, p_vinculos text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('psicologia','juridico');
  antes text;
begin
  select vinculos into antes from privado.voluntarios where perfil_id = eu for update;
  update privado.voluntarios set disponivel = p_disponivel, limite_casos = p_limite,
    disponibilidade = coalesce(p_disponibilidade, ''), vinculos = trim(p_vinculos) where perfil_id = eu;
  perform privado.registrar(case when antes is distinct from trim(p_vinculos)
    then 'vinculos_atualizados' else 'disponibilidade_atualizada' end, null, eu);
end $$;

-- Antes do aceite: só o resumo mínimo. Nunca nome, contato ou id do caso.
create function public.cs_meus_convites() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('psicologia','juridico');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'codigo', c.codigo, 'prioridade', c.prioridade,
      'area', e.area, 'uf', c.uf, 'categorias', c.categorias, 'resumo', c.resumo_minimo, 'prazo_em', e.prazo_em)
      order by e.prazo_em)
    from privado.encaminhamentos e join privado.casos c on c.id = e.caso_id
    where e.voluntario_id = eu and e.situacao = 'proposto' and e.prazo_em > now()
      and not privado.impedido(c.id, eu)), '[]');
end $$;

create function public.cs_responder_convite(p_id uuid, p_aceita boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('psicologia','juridico');
  e privado.encaminhamentos;
begin
  if p_aceita is null then raise exception 'Escolha aceitar ou recusar.' using errcode = '22023'; end if;
  select * into e from privado.encaminhamentos where id = p_id and voluntario_id = eu for update;
  if e.id is null or e.situacao <> 'proposto' or e.prazo_em <= now() or privado.impedido(e.caso_id, eu) then
    raise exception 'Este convite não está mais disponível.' using errcode = 'P0002';
  end if;
  update privado.encaminhamentos set situacao = case when p_aceita then 'aceito' else 'recusado' end,
    respondido_em = now(), finalizado_em = case when p_aceita then null else now() end where id = p_id;
  perform privado.registrar(case when p_aceita then 'convite_aceito' else 'convite_recusado' end, e.caso_id, eu);
end $$;

create function public.cs_meus_casos() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('psicologia','juridico');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'codigo', c.codigo, 'prioridade', c.prioridade,
      'area', e.area, 'uf', c.uf, 'categorias', c.categorias, 'resumo', c.resumo_minimo, 'situacao', e.situacao,
      'apoio', privado.consentiu(c.id, 'apoio')) order by c.prioridade, e.proposto_em)
    from privado.encaminhamentos e join privado.casos c on c.id = e.caso_id
    where e.voluntario_id = eu and e.situacao in ('aceito','em_atendimento') and not privado.impedido(c.id, eu)), '[]');
end $$;

create function public.cs_contato_do_meu_caso(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('psicologia','juridico');
  v_caso uuid;
begin
  select caso_id into v_caso from privado.encaminhamentos
    where id = p_id and voluntario_id = eu and situacao = 'em_atendimento' for share;
  if v_caso is null or privado.impedido(v_caso, eu) or not privado.consentiu(v_caso, 'apoio') then
    raise exception 'O contato ainda não está liberado ou o consentimento foi retirado.' using errcode = '42501';
  end if;
  perform privado.registrar('contato_visto', v_caso, null, 'atendimento');
  return privado.contato(v_caso);
end $$;

create function public.cs_concluir_atendimento(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('psicologia','juridico');
  v_caso uuid;
begin
  update privado.encaminhamentos set situacao = 'concluido', finalizado_em = now()
    where id = p_id and voluntario_id = eu and situacao = 'em_atendimento'
      and not privado.impedido(caso_id, eu) returning caso_id into v_caso;
  if v_caso is null then raise exception 'Atendimento não encontrado.' using errcode = 'P0002'; end if;
  perform privado.registrar('atendimento_concluido', v_caso);
end $$;

-- ───────────── Triagem e coordenação ─────────────

create function public.cs_fila() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao','triagem');
begin
  perform privado.expirar();
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'codigo', c.codigo,
      'prioridade', coalesce(c.prioridade, c.prioridade_sugerida), 'confirmada', c.prioridade is not null,
      'p0_assumido', c.p0_assumido_em is not null, 'menor_de_18', c.menor_de_18, 'areas', c.areas, 'uf', c.uf,
      'categorias', c.categorias, 'criado_em', c.criado_em,
      'encaminhamentos', coalesce((select jsonb_agg(jsonb_build_object('area', e.area, 'situacao', e.situacao, 'prazo_em', e.prazo_em))
         from privado.encaminhamentos e
         where e.caso_id = c.id and e.situacao in ('proposto','aceito','em_atendimento','concluido')), '[]'))
      order by coalesce(c.prioridade, c.prioridade_sugerida), c.criado_em)
    from privado.casos c where c.encerrado_em is null and not privado.impedido(c.id, eu)), '[]');
end $$;

create function public.cs_caso(p_caso uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao','triagem');
  c privado.casos;
  r jsonb;
begin
  perform privado.expirar();
  c := privado.abrir_caso(p_caso, eu);
  perform privado.registrar('caso_aberto', p_caso);
  r := to_jsonb(c) || jsonb_build_object(
    'confirmada_por', (select nome from privado.perfis where id = c.confirmada_por),
    'p0_assumido_por', (select nome from privado.perfis where id = c.p0_assumido_por),
    'consentimentos', jsonb_build_object('apoio', privado.consentiu(p_caso, 'apoio'),
        'dossie', privado.consentiu(p_caso, 'dossie'), 'publico', privado.consentiu(p_caso, 'publico')),
    'encaminhamentos', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'area', e.area, 'situacao', e.situacao,
        'voluntario', p.nome, 'proposto_em', e.proposto_em, 'prazo_em', e.prazo_em) order by e.proposto_em desc)
        from privado.encaminhamentos e join privado.perfis p on p.id = e.voluntario_id where e.caso_id = p_caso), '[]'));
  -- Impedimentos: só a coordenação vê.
  if exists (select 1 from privado.perfis where id = eu and papel = 'coordenacao') then
    r := r || jsonb_build_object('equipe', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome,
        'papel', p.papel, 'impedido', privado.impedido(p_caso, p.id)) order by p.nome)
      from privado.perfis p where p.situacao = 'ativo' and p.papel <> 'divulgacao' and p.id <> eu), '[]'));
  end if;
  return r;
end $$;

create function public.cs_contato_do_caso(p_caso uuid, p_motivo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao','triagem');
begin
  if p_motivo is null or p_motivo not in ('emergencia','primeiro_contato','concordancia','retorno') then
    raise exception 'Escolha o motivo do acesso.' using errcode = '22023';
  end if;
  perform privado.abrir_caso(p_caso, eu);
  perform privado.registrar('contato_visto', p_caso, null, p_motivo);
  return privado.contato(p_caso);
end $$;

create function public.cs_confirmar_prioridade(p_caso uuid, p_prioridade text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao','triagem');
  c privado.casos;
  atual text;
begin
  c := privado.abrir_caso(p_caso, eu);
  atual := coalesce(c.prioridade, c.prioridade_sugerida);
  if p_prioridade is null or p_prioridade not in ('P0','P1','P2','P3') then
    raise exception 'Escolha uma prioridade.' using errcode = '22023';
  end if;
  if atual = 'P0' and p_prioridade <> 'P0' and c.p0_assumido_em is null then
    raise exception 'Este é um alerta P0. A coordenação precisa assumir o alerta antes de mudar a prioridade.' using errcode = '22023';
  end if;
  update privado.casos set prioridade = p_prioridade, confirmada_por = eu, confirmada_em = now() where id = p_caso;
  -- Voltou a ser P0: é um alerta novo, que alguém precisa assumir de novo.
  if p_prioridade = 'P0' and atual <> 'P0' then
    update privado.casos set p0_assumido_por = null, p0_assumido_em = null where id = p_caso;
  end if;
  perform privado.registrar('prioridade_confirmada', p_caso, null, atual || ' para ' || p_prioridade);
end $$;

create function public.cs_assumir_p0(p_caso uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  c privado.casos;
begin
  c := privado.abrir_caso(p_caso, eu);
  if coalesce(c.prioridade, c.prioridade_sugerida) <> 'P0' or c.p0_assumido_em is not null then
    raise exception 'Este alerta já foi assumido.' using errcode = '22023';
  end if;
  update privado.casos set p0_assumido_por = eu, p0_assumido_em = now() where id = p_caso;
  perform privado.registrar('p0_assumido', p_caso);
end $$;

create function public.cs_salvar_resumo(p_caso uuid, p_resumo text) returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao','triagem');
begin
  perform privado.abrir_caso(p_caso, eu);
  update privado.casos set resumo_minimo = trim(coalesce(p_resumo, '')) where id = p_caso;
  perform privado.registrar('resumo_editado', p_caso);
end $$;

create function public.cs_sugerir(p_caso uuid, p_area text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  c privado.casos;
begin
  c := privado.abrir_caso(p_caso, eu);
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'uf', v.uf,
      'mesma_uf', v.uf is not distinct from c.uf, 'carga', privado.carga(p.id), 'limite', v.limite_casos,
      'disponibilidade', v.disponibilidade, 'vinculos', v.vinculos)
      order by (v.uf is not distinct from c.uf) desc, privado.carga(p.id), p.nome)
    from privado.perfis p join privado.voluntarios v on v.perfil_id = p.id
    where p.papel = p_area and p_area = any (c.areas) and p.situacao = 'ativo' and v.disponivel
      and privado.carga(p.id) < v.limite_casos and not privado.impedido(p_caso, p.id)
      and not exists (select 1 from privado.encaminhamentos e where e.caso_id = p_caso and e.voluntario_id = p.id
                      and e.situacao in ('recusado','sem_concordancia','interrompido'))), '[]');
end $$;

create function public.cs_propor(p_caso uuid, p_voluntario uuid, p_conflito_conferido boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  c privado.casos;
  v_area text;
begin
  perform privado.expirar();
  c := privado.abrir_caso(p_caso, eu);
  if c.encerrado_em is not null then
    raise exception 'Este caso está encerrado.' using errcode = '22023';
  elsif c.menor_de_18 then
    raise exception 'Caso de menor de 18: siga o protocolo próprio, sem convite pela fila.' using errcode = '22023';
  elsif c.prioridade is null then
    raise exception 'Confirme a prioridade antes de convidar alguém.' using errcode = '22023';
  elsif c.prioridade = 'P0' then
    raise exception 'Em P0 a coordenação faz o contato. Reclassifique depois do primeiro atendimento.' using errcode = '22023';
  elsif not privado.consentiu(p_caso, 'apoio') then
    raise exception 'Não há consentimento de apoio válido.' using errcode = '22023';
  elsif length(c.resumo_minimo) < 10 then
    raise exception 'Escreva o resumo mínimo antes de convidar alguém.' using errcode = '22023';
  elsif p_conflito_conferido is not true then
    raise exception 'Confira o conflito de interesse antes de convidar.' using errcode = '22023';
  end if;
  -- Trava a pessoa: dois convites simultâneos não passam do limite de casos.
  perform 1 from privado.voluntarios where perfil_id = p_voluntario for update;
  select papel into v_area from privado.perfis where id = p_voluntario for share;
  if v_area is null or not exists (select 1 from jsonb_array_elements(public.cs_sugerir(p_caso, v_area)) s
                                   where (s ->> 'id')::uuid = p_voluntario) then
    raise exception 'Esta pessoa não está disponível para este caso.' using errcode = '22023';
  end if;
  if exists (select 1 from privado.encaminhamentos e where e.caso_id = p_caso and e.area = v_area
             and e.situacao in ('proposto','aceito','em_atendimento')) then
    raise exception 'Já existe um convite ou atendimento nesta área.' using errcode = '22023';
  end if;
  insert into privado.encaminhamentos (caso_id, voluntario_id, area, proposto_por, prazo_em)
  values (p_caso, p_voluntario, v_area, eu,
          now() + case when c.prioridade = 'P1' then interval '24 hours' else interval '48 hours' end);
  perform privado.registrar('convite_enviado', p_caso, p_voluntario);
end $$;

create function public.cs_registrar_concordancia(p_id uuid, p_concorda boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao','triagem');
  v_caso uuid;
  e privado.encaminhamentos;
begin
  select caso_id into v_caso from privado.encaminhamentos where id = p_id;
  perform privado.abrir_caso(v_caso, eu);
  select * into e from privado.encaminhamentos where id = p_id for update;
  if e.situacao <> 'aceito' or p_concorda is null then
    raise exception 'Este encaminhamento não aguarda concordância.' using errcode = '22023';
  end if;
  update privado.encaminhamentos set situacao = case when p_concorda then 'em_atendimento' else 'sem_concordancia' end,
    concordancia_por = eu, concordancia_em = now(), finalizado_em = case when p_concorda then null else now() end
  where id = p_id;
  perform privado.registrar(case when p_concorda then 'vitima_concordou' else 'vitima_nao_concordou' end, v_caso, e.voluntario_id);
end $$;

create function public.cs_marcar_impedimento(p_caso uuid, p_perfil uuid, p_impedido boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  perform privado.abrir_caso(p_caso, eu);
  if p_perfil = eu then
    raise exception 'Peça a outra pessoa da coordenação para registrar o seu impedimento.' using errcode = '22023';
  end if;
  if p_impedido then
    insert into privado.impedimentos (caso_id, perfil_id, criado_por) values (p_caso, p_perfil, eu) on conflict do nothing;
    update privado.encaminhamentos set situacao = 'interrompido', finalizado_em = now()
      where caso_id = p_caso and voluntario_id = p_perfil and situacao in ('proposto','aceito','em_atendimento');
    -- Se quem assumiu o alerta P0 ficou impedido, o alerta volta a pedir alguém.
    update privado.casos set p0_assumido_por = null, p0_assumido_em = null where id = p_caso and p0_assumido_por = p_perfil;
  else
    delete from privado.impedimentos where caso_id = p_caso and perfil_id = p_perfil;
  end if;
  perform privado.registrar(case when p_impedido then 'impedimento_marcado' else 'impedimento_retirado' end, p_caso, p_perfil);
end $$;

create function public.cs_encerrar_caso(p_caso uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  c privado.casos;
begin
  c := privado.abrir_caso(p_caso, eu);
  if c.encerrado_em is not null then
    raise exception 'Este caso já está encerrado.' using errcode = '22023';
  elsif coalesce(c.prioridade, c.prioridade_sugerida) = 'P0' and c.p0_assumido_em is null then
    raise exception 'Assuma o alerta P0 antes de encerrar.' using errcode = '22023';
  end if;
  update privado.encaminhamentos set situacao = 'interrompido', finalizado_em = now()
    where caso_id = p_caso and situacao in ('proposto','aceito','em_atendimento');
  update privado.casos set encerrado_em = now() where id = p_caso;
  perform privado.registrar('caso_encerrado', p_caso);
end $$;

-- ───────────── Equipe ─────────────

create function public.cs_equipe() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'papel', p.papel, 'situacao', p.situacao,
      'sou_eu', p.id = eu, 'contato', v.contato, 'registro', v.registro, 'cidade', v.cidade, 'uf', v.uf,
      'experiencia', v.experiencia, 'disponibilidade', v.disponibilidade, 'vinculos', v.vinculos,
      'registro_ok', v.registro_em is not null, 'entrevista_ok', v.entrevista_em is not null,
      'conflito_ok', v.conflito_em is not null, 'termo_ok', v.termo_em is not null)
      order by array_position(array['pendente','ativo','suspenso','recusado'], p.situacao), p.nome)
    from privado.perfis p left join privado.voluntarios v on v.perfil_id = p.id), '[]');
end $$;

create function public.cs_conferir(p_perfil uuid, p_etapa text, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  quando timestamptz := case when p_ok then now() end;
  quem uuid := case when p_ok then eu end;
begin
  if p_perfil = eu then
    raise exception 'Você não pode conferir o próprio cadastro.' using errcode = '42501';
  end if;
  perform 1 from privado.perfis where id = p_perfil and situacao in ('pendente','suspenso') for update;
  if not found then
    raise exception 'A conferência só muda antes da aprovação ou durante a suspensão.' using errcode = '22023';
  end if;
  case p_etapa
    when 'registro'   then update privado.voluntarios set registro_em = quando, registro_por = quem where perfil_id = p_perfil;
    when 'entrevista' then update privado.voluntarios set entrevista_em = quando, entrevista_por = quem where perfil_id = p_perfil;
    when 'conflito'   then update privado.voluntarios set conflito_em = quando, conflito_por = quem where perfil_id = p_perfil;
    when 'termo'      then update privado.voluntarios set termo_em = quando, termo_por = quem where perfil_id = p_perfil;
    else raise exception 'Etapa desconhecida.' using errcode = '22023';
  end case;
  perform privado.registrar(case when p_ok then 'etapa_conferida' else 'etapa_desfeita' end, null, p_perfil, p_etapa);
end $$;

create function public.cs_decidir(p_perfil uuid, p_situacao text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  p privado.perfis;
begin
  if p_perfil = eu then
    raise exception 'Você não pode decidir sobre o próprio cadastro.' using errcode = '42501';
  end if;
  -- Uma decisão por vez, para duas suspensões simultâneas não esvaziarem a coordenação.
  perform pg_advisory_xact_lock(hashtext('cs_decidir'));
  select * into p from privado.perfis where id = p_perfil for update;
  if p.id is null then
    raise exception 'Cadastro não encontrado.' using errcode = 'P0002';
  end if;
  if p_situacao = 'ativo' and p.situacao in ('pendente','suspenso') then
    if p.papel <> 'coordenacao' and not exists (select 1 from privado.voluntarios v where v.perfil_id = p_perfil
        and v.entrevista_em is not null and v.conflito_em is not null and v.termo_em is not null
        and (v.registro_em is not null or p.papel in ('triagem','divulgacao'))) then
      raise exception 'Faltam etapas de conferência.' using errcode = '22023';
    end if;
  elsif p_situacao = 'recusado' and p.situacao = 'pendente' then
    null;
  elsif p_situacao = 'suspenso' and p.situacao = 'ativo' then
    if p.papel = 'coordenacao'
       and (select count(*) from privado.perfis where papel = 'coordenacao' and situacao = 'ativo') <= 2 then
      raise exception 'A coordenação precisa manter ao menos duas pessoas ativas.' using errcode = '22023';
    end if;
    update privado.encaminhamentos set situacao = 'interrompido', finalizado_em = now()
      where voluntario_id = p_perfil and situacao in ('proposto','aceito','em_atendimento');
  else
    raise exception 'Esta mudança não é possível.' using errcode = '22023';
  end if;
  update privado.perfis set situacao = p_situacao where id = p_perfil;
  perform privado.registrar('cadastro_' || p_situacao, null, p_perfil);
end $$;

-- Casos em que a própria pessoa está impedida somem desta lista, para não revelar o impedimento.
create function public.cs_acessos() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  return coalesce((select jsonb_agg(x.linha order by x.id desc) from (
    select a.id, jsonb_build_object('em', a.em, 'quem', coalesce(p.nome, 'Sistema'), 'acao', a.acao, 'caso', c.codigo,
           'alvo', t.nome, 'detalhe', a.detalhe) as linha
    from privado.acessos a
      left join privado.perfis p on p.id = a.perfil_id
      left join privado.perfis t on t.id = a.alvo_id
      left join privado.casos c on c.id = a.caso_id
    where a.caso_id is null or not privado.impedido(a.caso_id, eu)
    order by a.id desc limit 300) x), '[]');
end $$;

-- ───────────── Estatísticas ─────────────

-- Recebe {"rótulo": n}. Oculta grupos abaixo de 10 e, se der para descobrir o oculto
-- subtraindo do total, oculta também o menor grupo visível.
create function privado.ocultar_pequenos(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  r jsonb := '{}';
  k text;
  n int;
  escondidos int := 0;
  soma int := 0;
  menor text;
begin
  for k, n in select key, value::int from jsonb_each_text(coalesce(p, '{}')) loop
    if n < 10 then
      escondidos := escondidos + 1;
      soma := soma + n;
      r := r || jsonb_build_object(k, null);
    else
      r := r || jsonb_build_object(k, n);
    end if;
  end loop;
  if escondidos > 0 and (escondidos = 1 or soma < 10) then
    select key into menor from jsonb_each_text(r) where value is not null order by value::int, key limit 1;
    if menor is not null then
      r := r || jsonb_build_object(menor, null);
    end if;
  end if;
  return r;
end $$;

create function public.cs_estatisticas() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao','divulgacao');
  -- Só meses já fechados: o número não muda a cada caso novo.
  corte timestamptz := date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  total int;
  encaminhados int;
begin
  select count(*) into total from privado.casos where criado_em < corte;
  if total < 10 then
    return jsonb_build_object('total', null);
  end if;
  select count(distinct e.caso_id) into encaminhados
    from privado.encaminhamentos e join privado.casos c on c.id = e.caso_id
    where c.criado_em < corte and e.concordancia_em is not null and e.situacao <> 'sem_concordancia';
  return jsonb_build_object('total', total,
    'mes', (select privado.ocultar_pequenos(jsonb_object_agg(k, n)) from (
        select to_char(criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM') k, count(*) n
        from privado.casos where criado_em < corte group by 1) x),
    'uf', (select privado.ocultar_pequenos(jsonb_object_agg(k, n)) from (
        select coalesce(uf, 'Não informada') k, count(*) n from privado.casos where criado_em < corte group by 1) x),
    'prioridade', (select privado.ocultar_pequenos(jsonb_object_agg(k, n)) from (
        select coalesce(prioridade, prioridade_sugerida) k, count(*) n from privado.casos where criado_em < corte group by 1) x),
    'tipo', (select privado.ocultar_pequenos(jsonb_object_agg(k, n)) from (
        select k, count(*) n from privado.casos, unnest(categorias) k where criado_em < corte group by 1) x),
    'encaminhados', case when encaminhados >= 10 and total - encaminhados not between 1 and 9 then encaminhados end,
    'horas_ate_triagem', (select case when count(*) >= 10 then round((percentile_cont(0.5) within group
        (order by extract(epoch from confirmada_em - criado_em)))::numeric / 3600, 1) end
        from privado.casos where criado_em < corte and confirmada_em is not null));
end $$;

-- ───────────── Permissões ─────────────

revoke all on all tables in schema privado from public, anon, authenticated;
revoke all on all functions in schema privado from public, anon, authenticated;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'cs\_%' loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
