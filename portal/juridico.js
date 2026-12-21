// Área do jurídico autorizado: pessoas apontadas, mapa de conexões e dossiês.
import { h, avisar, botao, campo, marcar, formulario, confirmar, data, pares, tipos } from './ui.js';

const CAMPO = { nome: 'Nome ou apelido', redes: 'Redes sociais', grupo: 'Grupo ou ordem', funcao: 'Função', onde: 'Lugar', quando: 'Período' };
const SITUACAO = [['relatado', 'Relatado'], ['documentado', 'Documentado'], ['encaminhado', 'Encaminhado'], ['descartado', 'Descartado']];
const nomeDa = (s) => SITUACAO.find(([k]) => k === s)[1];
const AVISO = h('p', { classe: 'nota' }, '"Pessoa apontada" é quem foi citado em um relato. Não significa culpa. Aqui só entram relatos de vítimas que autorizaram o dossiê.');
const unicos = (l) => [...new Set(l)];
const rotulo = (relatos) => unicos(relatos.map((r) => r.dados.nome?.valor).filter(Boolean)).join(' / ') || 'Sem nome informado';

export function criarJuridico({ api, fazer, ir }) {
  // ───────────── Pessoas apontadas ─────────────

  const umDado = (r, k) => {
    const d = r.dados[k];
    return h('li', {}, h('p', {}, h('strong', {}, CAMPO[k] + ': '), d.valor), h('p', { classe: 'suave' }, `Situação: ${nomeDa(d.situacao)}. Origem: relato ${r.codigo}.${d.nota ? ' ' + d.nota : ''}`),
      h('details', {}, h('summary', { 'aria-label': `Mudar situação de ${CAMPO[k].toLowerCase()}, relato ${r.codigo}` }, 'Mudar situação'), formulario([campo('Situação', 's', { opcoes: SITUACAO, valor: d.situacao }),
        campo('Em que se baseia', 'nota', { linhas: 2, maxlength: 500, valor: d.nota, ajuda: 'Qual documento, para onde foi encaminhado ou por que foi descartado.' })], 'Salvar situação',
      (f) => fazer('cs_situacao_do_dado', { p_caso: r.caso, p_campo: k, p_situacao: f.s, p_nota: f.nota }, 'Situação salva.'))));
  };

  async function telaPessoas() {
    const x = await api().rpc('cs_conexoes');
    const de = (id) => x.relatos.find((r) => r.caso === id);
    const pessoas = Map.groupBy ? Map.groupBy(x.relatos.filter((r) => r.pessoa), (r) => r.pessoa)
      : x.relatos.filter((r) => r.pessoa).reduce((m, r) => m.set(r.pessoa, [...(m.get(r.pessoa) ?? []), r]), new Map());
    return ['Pessoas apontadas', AVISO,
      x.possiveis.length > 0 && h('section', { classe: 'folha' }, h('h2', {}, 'Podem ser a mesma pessoa'), h('p', {}, 'O sistema só compara nomes e redes escritos nos relatos. Decida com base nas provas.'),
        h('ul', { classe: 'itens' }, x.possiveis.map(({ a, b }) => { const [p, q] = [de(a), de(b)]; return h('li', {},
          pares([p, q].map((r) => [r.codigo, [r.dados.nome?.valor, r.dados.redes?.valor, r.dados.grupo?.valor].filter(Boolean).join('; ')])),
          h('div', { classe: 'linha' },
            botao('É a mesma pessoa', async () => { if (await confirmar('Juntar os dois relatos?', `${p.codigo} e ${q.codigo} passam a apontar para a mesma pessoa. Dá para separar depois.`, 'Juntar')) await fazer('cs_mesma_pessoa', { p_caso_a: a, p_caso_b: b, p_mesma: true }, 'Relatos juntados.'); }),
            botao('São pessoas diferentes', () => fazer('cs_mesma_pessoa', { p_caso_a: a, p_caso_b: b, p_mesma: false }, 'Anotado: são pessoas diferentes.'), 'claro'))); }))),
      ...(pessoas.size ? [...pessoas.values()].map((rs) => h('section', { classe: 'folha' }, h('h2', {}, rotulo(rs)), h('p', {}, rs.length === 1 ? 'Citada em 1 relato.' : `Citada em ${rs.length} relatos.`),
        rs.map((r) => h('div', { classe: 'relato' }, h('h3', {}, 'Relato ' + r.codigo), h('p', { classe: 'suave' }, tipos(r.categorias)),
          h('ul', { classe: 'itens' }, Object.keys(CAMPO).filter((k) => r.dados[k]).map((k) => umDado(r, k))),
          rs.length > 1 && botao(`Separar o relato ${r.codigo}`, async () => { if (await confirmar('Separar este relato?', 'Ele deixa de fazer parte desta pessoa apontada.', 'Separar')) await fazer('cs_separar_pessoa', { p_caso: r.caso }, 'Relato separado.'); }, 'claro')))))
        : [h('div', { classe: 'folha' }, h('p', {}, 'Nenhuma pessoa apontada em relatos com autorização para dossiê.'))])];
  }

  // ───────────── Mapa de conexões ─────────────

  const chave = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  function ligacoes(relatos) {
    const nos = new Map();
    const por = (tipo, k, texto, r, situacao) => { const id = tipo + k; if (!nos.has(id)) nos.set(id, { tipo, texto, fontes: [] }); nos.get(id).fontes.push({ caso: r.caso, codigo: r.codigo, situacao }); };
    for (const r of relatos) {
      if (r.pessoa) por('Pessoa apontada', r.pessoa, rotulo(relatos.filter((x) => x.pessoa === r.pessoa)), r, r.dados.nome?.situacao ?? 'relatado');
      for (const [c, tipo] of [['grupo', 'Grupo'], ['onde', 'Lugar'], ['quando', 'Período']])
        if (r.dados[c] && r.dados[c].situacao !== 'descartado') por(tipo, chave(r.dados[c].valor), r.dados[c].valor, r, r.dados[c].situacao);
    }
    return [...nos.values()].filter((x) => x.fontes.some((f) => f.situacao !== 'descartado')).sort((a, b) => b.fontes.length - a.fontes.length || a.tipo.localeCompare(b.tipo));
  }

  const NS = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, ...f) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); e.append(...f); return e; };
  function desenho(relatos, nos) {
    const PASSO = 46, alt = Math.max(relatos.length, nos.length) * PASSO + 20;
    const y = (i, n) => 10 + PASSO / 2 + i * PASSO + ((alt - 20) - n * PASSO) / 2;
    const curto = (t) => (t.length > 34 ? t.slice(0, 33) + '…' : t);
    const linhas = [], caixas = [];
    nos.forEach((no, j) => {
      const yn = y(j, nos.length);
      for (const f of no.fontes) linhas.push(s('line', { x1: 150, y1: y(relatos.findIndex((r) => r.caso === f.caso), relatos.length), x2: 380, y2: yn, class: no.fontes.length > 1 ? 'liga forte' : 'liga' }));
      caixas.push(s('rect', { x: 380, y: yn - 19, width: 330, height: 38, rx: 4, class: no.fontes.length > 1 ? 'no comum' : 'no' }), s('text', { x: 392, y: yn - 3, class: 'tipo' }, no.tipo), s('text', { x: 392, y: yn + 13 }, curto(no.texto)));
    });
    relatos.forEach((r, i) => { const yr = y(i, relatos.length); caixas.push(s('rect', { x: 10, y: yr - 15, width: 140, height: 30, rx: 4, class: 'origem' }), s('text', { x: 80, y: yr + 5, 'text-anchor': 'middle', class: 'claro' }, r.codigo)); });
    return s('svg', { viewBox: `0 0 720 ${alt}`, class: 'mapa', 'aria-hidden': 'true' }, ...linhas, ...caixas);
  }

  async function telaMapa() {
    const x = await api().rpc('cs_conexoes');
    if (!x.relatos.length) return ['Mapa de conexões', AVISO, h('div', { classe: 'folha' }, h('p', {}, 'Nenhum relato com autorização para dossiê.'))];
    const nos = ligacoes(x.relatos);
    return ['Mapa de conexões', AVISO,
      h('p', { classe: 'nota' }, h('strong', {}, 'Vínculo com um grupo não indica participação em crime.'), ' Cada linha existe porque um relato disse aquilo. Coincidência não é prova.'),
      nos.length ? [h('div', { classe: 'folha rolar', tabindex: '0', role: 'region', 'aria-label': 'Desenho das conexões. A tabela abaixo traz a mesma informação.' }, desenho(x.relatos, nos)),
        h('div', { classe: 'folha rolar', tabindex: '0', role: 'region', 'aria-label': 'Tabela de conexões' }, h('table', {}, h('caption', {}, 'Conexões e suas fontes'),
          h('thead', {}, h('tr', {}, ['O quê', 'Tipo', 'Relatos de origem'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, nos.map((no) => h('tr', {}, h('td', {}, no.texto), h('td', {}, no.tipo), h('td', {}, no.fontes.map((f) => `${f.codigo} (${nomeDa(f.situacao).toLowerCase()})`).join(', ')))))))]
        : h('div', { classe: 'folha' }, h('p', {}, 'Os relatos autorizados ainda não trazem pessoa, grupo, lugar ou período.'))].flat();
  }

  // ───────────── Dossiês ─────────────

  async function telaDossies() {
    const [l, x] = await Promise.all([api().rpc('cs_dossies'), api().rpc('cs_conexoes')]);
    return ['Dossiês', h('p', {}, 'O dossiê separa o que foi relatado, o que está documentado e o que falta apurar. Só pode ser entregue depois de revisado e aprovado.'),
      l.length > 0 && h('section', { classe: 'folha' }, h('h2', {}, 'Preparados'), h('ul', { classe: 'itens' }, l.map((d) => h('li', {}, h('h3', {}, d.codigo),
        h('p', {}, `Para ${d.destino}. Relatos: ${d.relatos.join(', ')}.`),
        h('p', {}, h('strong', {}, !d.valido ? 'Não pode ser usado: uma vítima retirou a autorização.' : d.aprovado_em ? `Aprovado por ${d.aprovado_por} em ${data(d.aprovado_em)}.` : 'Aguardando revisão e aprovação.')),
        d.valido && botao(d.aprovado_em ? 'Abrir ' + d.codigo : 'Revisar ' + d.codigo, () => ir('dossie', d.id), 'claro'))))),
      h('section', { classe: 'folha' }, h('h2', {}, 'Preparar um dossiê'), x.relatos.length ? h('form', { onsubmit: async (ev) => {
        ev.preventDefault();
        const f = new FormData(ev.currentTarget);
        try { await fazer('cs_criar_dossie', { p_casos: `{${f.getAll('caso')}}`, p_destino: f.get('destino'), p_falta_apurar: f.get('falta') }, 'Dossiê preparado. Agora revise.'); } catch (e) { avisar(e.message); }
      } }, h('fieldset', { classe: 'campo' }, h('legend', {}, 'Relatos que entram'), x.relatos.map((r) => marcar(`${r.codigo}: ${tipos(r.categorias)}`, { name: 'caso', value: r.caso }))),
      campo('Para qual autoridade', 'destino', { required: true, minlength: 3, maxlength: 200, ajuda: 'Por exemplo, a delegacia ou a promotoria.' }),
      campo('O que ainda falta apurar', 'falta', { linhas: 4, required: true, minlength: 3, maxlength: 5000 }), h('button', {}, 'Preparar dossiê'))
        : h('p', {}, 'Nenhum relato com autorização para dossiê.'))];
  }

  async function telaDossie(id) {
    const d = await api().rpc('cs_abrir_dossie', { p_id: id });
    const DET = { testemunhas: 'Quem viu ou sabe', bo: 'B.O.', provas: 'O que a vítima diz ter guardado', valor: 'Valor', datas: 'Datas dos pagamentos', pagamento: 'Forma de pagamento', prometido: 'O que foi prometido', comprovantes: 'Comprovantes' };
    const dados = (sits) => d.relatos.flatMap((r) => Object.keys(CAMPO).filter((k) => r.dados[k] && sits.includes(r.dados[k].situacao)).map((k) => h('li', {}, h('p', {}, h('strong', {}, CAMPO[k] + ': '), r.dados[k].valor),
      h('p', { classe: 'suave' }, `Fonte: relato ${r.codigo}. Situação: ${nomeDa(r.dados[k].situacao).toLowerCase()}.${r.dados[k].nota ? ' ' + r.dados[k].nota : ''}`))));
    const lista = (l, vazio) => (l.length ? h('ul', { classe: 'itens' }, l) : h('p', {}, vazio));
    const ok = h('input', { type: 'checkbox' });
    return [`Dossiê ${d.codigo}`,
      h('div', { classe: 'linha nao-imprimir' }, h('button', { type: 'button', classe: 'link', onclick: () => ir('dossies') }, 'Voltar para os dossiês'), d.aprovado_em && botao('Imprimir ou salvar em PDF', async () => window.print())),
      !d.aprovado_em && h('p', { classe: 'erro' }, h('strong', {}, 'Rascunho para revisão. Não entregue.')),
      h('section', { classe: 'folha' }, h('h2', {}, 'Sobre este documento'), pares([['Destino', d.destino], ['Preparado em', data(d.criado_em)], ['Aprovação', d.aprovado_em ? `${d.aprovado_por}, em ${data(d.aprovado_em)}` : 'Pendente']]),
        h('p', {}, 'Os relatos são declarações das vítimas, transcritas sem alteração, e ainda precisam ser apurados. "Pessoa apontada" é quem foi citado; não há aqui conclusão sobre culpa. As categorias só organizam o atendimento e não são classificação jurídica.'),
        h('p', {}, 'As vítimas aparecem por código. A identificação é tratada à parte, com cada uma delas.')),
      h('section', { classe: 'folha' }, h('h2', {}, '1. O que foi relatado'), d.relatos.map((r) => h('div', { classe: 'relato' }, h('h3', {}, 'Relato ' + r.codigo),
        pares([['Recebido em', data(r.recebido_em)], ['Forma', r.anonimo ? 'Anônimo' : 'Identificado'], ['Autorização para dossiê', data(r.autorizado_em)], ['Tipo informado', tipos(r.categorias)], ...Object.entries(DET).filter(([k]) => r.detalhes[k]).map(([k, t]) => [t, r.detalhes[k]])]),
        h('p', { classe: 'texto' }, r.texto || 'A vítima não escreveu texto.'), r.adendos.map((a) => [h('p', {}, h('strong', {}, `Acrescentado pela vítima em ${data(a.em)}`)), h('p', { classe: 'texto' }, a.texto)]))),
        h('h3', {}, 'Dados só relatados'), lista(dados(['relatado', 'encaminhado']), 'Nenhum.')),
      h('section', { classe: 'folha' }, h('h2', {}, '2. O que está documentado'), lista(dados(['documentado']), 'Nenhum dado documentado até agora.')),
      h('section', { classe: 'folha' }, h('h2', {}, '3. O que falta apurar'), h('p', { classe: 'texto' }, d.falta_apurar),
        d.relatos.some((r) => Object.values(r.dados).some((v) => v.situacao === 'descartado')) && h('p', { classe: 'suave' }, 'Há dados descartados na análise, que não constam neste documento.')),
      !d.aprovado_em && h('section', { classe: 'folha nao-imprimir' }, h('h2', {}, 'Aprovar'), h('p', {}, 'Só uma advogada ou um advogado autorizado aprova. Procure nomes ou detalhes que identifiquem a vítima no texto do relato.'),
        h('label', { classe: 'marcar' }, ok, h('span', {}, 'Li o dossiê inteiro e ele pode ser entregue a esta autoridade')),
        botao('Aprovar dossiê', () => fazer('cs_aprovar_dossie', { p_id: d.id, p_confirmo: ok.checked }, 'Dossiê aprovado.')))];
  }

  return { telaPessoas, telaMapa, telaDossies, telaDossie };
}
