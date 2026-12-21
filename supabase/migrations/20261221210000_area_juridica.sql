-- Círculo Seguro: área jurídica (pessoas apontadas, conexões e dossiê para autoridades)
--
--  * Só entra quem é do jurídico, está ativo E foi autorizado pela coordenação.
--  * Só aparecem relatos da própria vítima com consentimento (b) válido AGORA.
--    Se ela retirar a autorização, o relato some daqui na hora.
--  * Todo dado mostra o relato de origem e a situação. Nada é juntado sem confirmação humana.
--  * Não há nota, coleta em redes, monitoramento nem busca de endereço ou família.

create table privado.autorizados_dossie (
  perfil_id uuid primary key references privado.perfis (id) on delete cascade,
  por       uuid not null references privado.perfis (id),
  em        timestamptz not null default now()
);

-- Cada relato começa com a sua própria pessoa. Só uma pessoa autorizada pode juntar.
alter table privado.apontados add column pessoa_id uuid not null default gen_random_uuid();
create index on privado.apontados (pessoa_id);

create table privado.dados_situacao (
  caso_id  uuid not null references privado.casos (id) on delete cascade,
  campo    text not null check (campo in ('nome','redes','grupo','funcao','onde','quando')),
  situacao text not null check (situacao in ('relatado','documentado','encaminhado','descartado')),
  nota     text not null default '' check (length(nota) <= 500),
  por      uuid not null references privado.perfis (id),
  em       timestamptz not null default now(),
  primary key (caso_id, campo)
);

-- Pares que alguém conferiu e concluiu que são pessoas diferentes.
create table privado.pessoas_diferentes (
  caso_a uuid not null references privado.casos (id) on delete cascade,
  caso_b uuid not null references privado.casos (id) on delete cascade,
  por    uuid not null references privado.perfis (id),
  em     timestamptz not null default now(),
  primary key (caso_a, caso_b),
  check (caso_a < caso_b)
);

create table privado.dossies (
  id           uuid primary key default gen_random_uuid(),
  codigo       text not null unique default 'DS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6)),
  casos        uuid[] not null check (cardinality(casos) between 1 and 200),
  destino      text not null check (length(destino) between 3 and 200),
  falta_apurar text not null check (length(falta_apurar) between 3 and 5000),
  criado_por   uuid not null references privado.perfis (id),
  criado_em    timestamptz not null default now(),
  aprovado_por uuid references privado.perfis (id),
  aprovado_em  timestamptz
);

alter table privado.autorizados_dossie enable row level security;
alter table privado.dados_situacao     enable row level security;
alter table privado.pessoas_diferentes enable row level security;
alter table privado.dossies            enable row level security;

-- ───────────── Verificações ─────────────

create function privado.exigir_dossie() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('juridico');
begin
  if not exists (select 1 from privado.autorizados_dossie where perfil_id = eu) then
    raise exception 'Esta área é só para o jurídico autorizado pela coordenação.' using errcode = '42501';
  end if;
  return eu;
end $$;

create function privado.no_dossie(p_caso uuid, p_eu uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from privado.relatos where caso_id = p_caso and quem = 'vitima')
     and privado.consentiu(p_caso, 'dossie') and not privado.impedido(p_caso, p_eu)
$$;

create function privado.exigir_no_dossie(p_caso uuid, p_eu uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_caso is null or not privado.no_dossie(p_caso, p_eu) then
    raise exception 'Relato não encontrado ou sem autorização para dossiê.' using errcode = 'P0002';
  end if;
end $$;

-- {"nome": {"valor": "...", "situacao": "relatado", "nota": ""}, ...} só com o que foi informado.
create function privado.dados_do_relato(p_caso uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.campo, jsonb_build_object('valor', x.valor,
      'situacao', coalesce(s.situacao, 'relatado'), 'nota', coalesce(s.nota, ''))), '{}')
  from (select 'nome' campo, nome valor from privado.apontados where caso_id = p_caso
        union all select 'redes', redes from privado.apontados where caso_id = p_caso
        union all select 'grupo', grupo from privado.apontados where caso_id = p_caso
        union all select 'funcao', funcao from privado.apontados where caso_id = p_caso
        union all select 'onde', detalhes ->> 'onde' from privado.relatos where caso_id = p_caso
        union all select 'quando', detalhes ->> 'quando' from privado.relatos where caso_id = p_caso) x
    left join privado.dados_situacao s on s.caso_id = p_caso and s.campo = x.campo
  where coalesce(x.valor, '') <> ''
$$;

-- ───────────── Pessoas apontadas e conexões ─────────────

create function public.cs_conexoes() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir_dossie();
begin
  perform privado.registrar('conexoes_abertas');
  return jsonb_build_object(
    'relatos', coalesce((select jsonb_agg(jsonb_build_object('caso', c.id, 'codigo', c.codigo, 'pessoa', a.pessoa_id,
        'categorias', c.categorias, 'dados', privado.dados_do_relato(c.id)) order by c.criado_em)
      from privado.casos c left join privado.apontados a on a.caso_id = c.id where privado.no_dossie(c.id, eu)), '[]'),
    -- Só sugere. Quem decide é uma pessoa.
    'possiveis', coalesce((select jsonb_agg(jsonb_build_object('a', a.caso_id, 'b', b.caso_id))
      from privado.apontados a join privado.apontados b on a.caso_id < b.caso_id and a.pessoa_id <> b.pessoa_id
      where privado.no_dossie(a.caso_id, eu) and privado.no_dossie(b.caso_id, eu)
        and (privado.parece_ser(a.nome, b.nome, b.redes, '') or privado.parece_ser(b.nome, a.nome, a.redes, '')
             or privado.palavras(a.redes) && (select array_agg(p) from unnest(privado.palavras(b.redes)) p
                  where length(p) > 4 and p not in ('https','instagram','facebook','youtube','tiktok','twitter','threads','telegram','whatsapp','linkedin')))
        and not exists (select 1 from privado.pessoas_diferentes d where d.caso_a = a.caso_id and d.caso_b = b.caso_id)), '[]'));
end $$;

create function public.cs_situacao_do_dado(p_caso uuid, p_campo text, p_situacao text, p_nota text) returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir_dossie();
begin
  perform privado.exigir_no_dossie(p_caso, eu);
  if not privado.dados_do_relato(p_caso) ? coalesce(p_campo, '') then
    raise exception 'Este dado não foi informado no relato.' using errcode = '22023';
  end if;
  if p_situacao is null or p_situacao not in ('relatado','documentado','encaminhado','descartado') then
    raise exception 'Escolha uma situação.' using errcode = '22023';
  end if;
  if p_situacao <> 'relatado' and length(privado.texto(p_nota, 500)) < 5 then
    raise exception 'Explique em que se baseia: qual documento, para onde foi ou por que descartou.' using errcode = '22023';
  end if;
  insert into privado.dados_situacao (caso_id, campo, situacao, nota, por) values (p_caso, p_campo, p_situacao, privado.texto(p_nota, 500), eu)
  on conflict (caso_id, campo) do update set situacao = excluded.situacao, nota = excluded.nota, por = excluded.por, em = now();
  perform privado.registrar('dado_' || p_situacao, p_caso, null, p_campo);
end $$;

create function public.cs_mesma_pessoa(p_caso_a uuid, p_caso_b uuid, p_mesma boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir_dossie();
  pa uuid;
  pb uuid;
begin
  perform privado.exigir_no_dossie(p_caso_a, eu);
  perform privado.exigir_no_dossie(p_caso_b, eu);
  select pessoa_id into pa from privado.apontados where caso_id = p_caso_a for update;
  select pessoa_id into pb from privado.apontados where caso_id = p_caso_b for update;
  if pa is null or pb is null or p_caso_a = p_caso_b or p_mesma is null then
    raise exception 'Escolha dois relatos com pessoa apontada.' using errcode = '22023';
  end if;
  if p_mesma then
    delete from privado.pessoas_diferentes where caso_a = least(p_caso_a, p_caso_b) and caso_b = greatest(p_caso_a, p_caso_b);
    update privado.apontados set pessoa_id = pa where pessoa_id = pb;
  else
    insert into privado.pessoas_diferentes values (least(p_caso_a, p_caso_b), greatest(p_caso_a, p_caso_b), eu) on conflict do nothing;
  end if;
  perform privado.registrar(case when p_mesma then 'pessoas_juntadas' else 'pessoas_diferentes' end, p_caso_a);
  perform privado.registrar(case when p_mesma then 'pessoas_juntadas' else 'pessoas_diferentes' end, p_caso_b);
end $$;

create function public.cs_separar_pessoa(p_caso uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir_dossie();
begin
  perform privado.exigir_no_dossie(p_caso, eu);
  update privado.apontados set pessoa_id = gen_random_uuid() where caso_id = p_caso;
  perform privado.registrar('pessoa_separada', p_caso);
end $$;

-- ───────────── Dossiê para autoridades ─────────────

create function privado.dossie_valido(p_casos uuid[], p_eu uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from unnest(p_casos) x where not privado.no_dossie(x, p_eu))
$$;

create function public.cs_dossies() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir_dossie();
begin
  -- Dossiê com caso em que a pessoa está impedida não aparece para ela.
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'codigo', d.codigo, 'destino', d.destino, 'falta_apurar', d.falta_apurar,
      'relatos', (select jsonb_agg(c.codigo order by c.codigo) from privado.casos c where c.id = any (d.casos)),
      'criado_por', p.nome, 'criado_em', d.criado_em, 'aprovado_por', q.nome, 'aprovado_em', d.aprovado_em,
      'valido', privado.dossie_valido(d.casos, eu)) order by d.criado_em desc)
    from privado.dossies d join privado.perfis p on p.id = d.criado_por left join privado.perfis q on q.id = d.aprovado_por
    where not exists (select 1 from unnest(d.casos) x where privado.impedido(x, eu))), '[]');
end $$;

create function public.cs_criar_dossie(p_casos uuid[], p_destino text, p_falta_apurar text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir_dossie();
  lista uuid[] := array(select distinct x from unnest(p_casos) x where x is not null);
  v text;
begin
  if cardinality(lista) = 0 or not privado.dossie_valido(lista, eu) then
    raise exception 'Escolha ao menos um relato com autorização para dossiê.' using errcode = '22023';
  end if;
  if length(privado.texto(p_destino, 200)) < 3 or length(privado.texto(p_falta_apurar, 5000)) < 3 then
    raise exception 'Informe o destino e o que ainda falta apurar.' using errcode = '22023';
  end if;
  insert into privado.dossies (casos, destino, falta_apurar, criado_por) values (lista, trim(p_destino), trim(p_falta_apurar), eu) returning codigo into v;
  perform privado.registrar('dossie_criado', x, null, v) from unnest(lista) x;
end $$;

create function privado.abrir_dossie(p_id uuid, p_eu uuid) returns privado.dossies
language plpgsql security definer set search_path = '' as $$
declare d privado.dossies;
begin
  select * into d from privado.dossies where id = p_id for update;
  if d.id is null or exists (select 1 from unnest(d.casos) x where privado.impedido(x, p_eu)) then
    raise exception 'Dossiê não encontrado.' using errcode = 'P0002';
  end if;
  if not privado.dossie_valido(d.casos, p_eu) then
    raise exception 'Uma das vítimas retirou a autorização. Crie outro dossiê sem o relato dela.' using errcode = '22023';
  end if;
  return d;
end $$;

create function public.cs_aprovar_dossie(p_id uuid, p_confirmo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir_dossie();
  d privado.dossies;
begin
  d := privado.abrir_dossie(p_id, eu);
  if p_confirmo is not true then
    raise exception 'Confirme que revisou o dossiê inteiro.' using errcode = '22023';
  end if;
  if d.aprovado_em is not null then
    raise exception 'Este dossiê já foi aprovado.' using errcode = '22023';
  end if;
  update privado.dossies set aprovado_por = eu, aprovado_em = now() where id = p_id;
  perform privado.registrar('dossie_aprovado', x, null, d.codigo) from unnest(d.casos) x;
end $$;

-- Antes da aprovação serve para revisar; depois, para entregar. Os dois acessos ficam registrados.
-- A identidade da vítima não entra: é entregue à parte, com ela.
create function public.cs_abrir_dossie(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir_dossie();
  d privado.dossies;
begin
  d := privado.abrir_dossie(p_id, eu);
  perform privado.registrar(case when d.aprovado_em is null then 'dossie_revisado' else 'dossie_exportado' end, x, null, d.codigo) from unnest(d.casos) x;
  return jsonb_build_object('id', d.id, 'codigo', d.codigo, 'destino', d.destino, 'falta_apurar', d.falta_apurar, 'criado_em', d.criado_em,
    'aprovado_por', (select p.nome || coalesce(', ' || v.registro, '') from privado.perfis p left join privado.voluntarios v on v.perfil_id = p.id where p.id = d.aprovado_por),
    'aprovado_em', d.aprovado_em,
    'relatos', (select jsonb_agg(jsonb_build_object('codigo', c.codigo, 'recebido_em', c.criado_em, 'anonimo', c.anonimo, 'categorias', c.categorias,
        'texto', r.texto, 'detalhes', r.detalhes - 'onde' - 'quando', 'dados', privado.dados_do_relato(c.id), 'pessoa', a.pessoa_id,
        'adendos', coalesce((select jsonb_agg(jsonb_build_object('em', m.em, 'texto', m.texto) order by m.id)
                             from privado.mensagens m where m.caso_id = c.id and m.tipo = 'adendo'), '[]'),
        'autorizado_em', (select max(k.em) from privado.consentimentos k where k.caso_id = c.id and k.tipo = 'dossie' and k.concedido)) order by c.criado_em)
      from privado.casos c join privado.relatos r on r.caso_id = c.id left join privado.apontados a on a.caso_id = c.id where c.id = any (d.casos)));
end $$;

-- ───────────── Coordenação: autorizar o jurídico e excluir dados ─────────────

create function public.cs_autorizar_juridico(p_perfil uuid, p_autoriza boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  if p_autoriza then
    if not exists (select 1 from privado.perfis where id = p_perfil and papel = 'juridico' and situacao = 'ativo') then
      raise exception 'Só uma pessoa ativa do jurídico pode ser autorizada.' using errcode = '22023';
    end if;
    insert into privado.autorizados_dossie (perfil_id, por) values (p_perfil, eu) on conflict do nothing;
  else
    delete from privado.autorizados_dossie where perfil_id = p_perfil;
  end if;
  perform privado.registrar(case when p_autoriza then 'juridico_autorizado' else 'juridico_desautorizado' end, null, p_perfil);
end $$;

-- Suspensão tira também esta autorização: ao voltar, precisa ser dada de novo.
create function privado.tirar_autorizacao() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao <> 'ativo' or new.papel <> 'juridico' then
    delete from privado.autorizados_dossie where perfil_id = new.id;
  end if;
  return null;
end $$;
create trigger tirar_autorizacao after update on privado.perfis for each row execute function privado.tirar_autorizacao();

-- Apaga o que identifica ou conta a história. Fica só a linha do caso, para as estatísticas, e o registro de acessos.
create function public.cs_excluir_dados(p_caso uuid, p_codigo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  eu uuid := privado.exigir('coordenacao');
  c privado.casos;
begin
  c := privado.abrir_caso(p_caso, eu);
  if c.encerrado_em is null then
    raise exception 'Encerre o caso antes de excluir os dados.' using errcode = '22023';
  end if;
  if upper(trim(coalesce(p_codigo, ''))) <> c.codigo then
    raise exception 'Digite o código do caso para confirmar.' using errcode = '22023';
  end if;
  delete from privado.identidades where caso_id = p_caso;
  delete from privado.relatos where caso_id = p_caso;
  delete from privado.apontados where caso_id = p_caso;
  delete from privado.mensagens where caso_id = p_caso;
  delete from privado.acompanhamento where caso_id = p_caso;
  delete from privado.dados_situacao where caso_id = p_caso;
  delete from privado.pessoas_diferentes where p_caso in (caso_a, caso_b);
  update privado.casos set resumo_minimo = '' where id = p_caso;
  perform privado.registrar('dados_excluidos', p_caso);
end $$;

create function public.cs_encerrados() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  return coalesce((select jsonb_agg(x.l) from (select jsonb_build_object('id', c.id, 'codigo', c.codigo, 'encerrado_em', c.encerrado_em) l
    from privado.casos c where c.encerrado_em is not null and not privado.impedido(c.id, eu)
      and (exists (select 1 from privado.identidades i where i.caso_id = c.id) or exists (select 1 from privado.relatos r where r.caso_id = c.id))
    order by c.encerrado_em limit 200) x), '[]');
end $$;

-- ───────────── Funções que já existiam e passam a mostrar a autorização ─────────────

create or replace function public.cs_meu_perfil() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.sessao();
begin
  return (select jsonb_build_object('id', p.id, 'nome', p.nome, 'papel', p.papel, 'situacao', p.situacao,
            'disponivel', v.disponivel, 'limite_casos', v.limite_casos, 'disponibilidade', v.disponibilidade,
            'vinculos', v.vinculos, 'dossie', exists (select 1 from privado.autorizados_dossie d where d.perfil_id = p.id))
          from privado.perfis p left join privado.voluntarios v on v.perfil_id = p.id where p.id = eu);
end $$;

create or replace function public.cs_equipe() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare eu uuid := privado.exigir('coordenacao');
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'papel', p.papel, 'situacao', p.situacao,
      'sou_eu', p.id = eu, 'contato', v.contato, 'registro', v.registro, 'cidade', v.cidade, 'uf', v.uf,
      'experiencia', v.experiencia, 'disponibilidade', v.disponibilidade, 'vinculos', v.vinculos,
      'registro_ok', v.registro_em is not null, 'entrevista_ok', v.entrevista_em is not null,
      'conflito_ok', v.conflito_em is not null, 'termo_ok', v.termo_em is not null,
      'dossie', exists (select 1 from privado.autorizados_dossie d where d.perfil_id = p.id))
      order by array_position(array['pendente','ativo','suspenso','recusado'], p.situacao), p.nome)
    from privado.perfis p left join privado.voluntarios v on v.perfil_id = p.id), '[]');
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
