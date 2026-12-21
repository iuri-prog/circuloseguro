import config from './config.js';
import { h, avisar, botao, campo, marcar, formulario, confirmar, data, ha, prioridade, pares, tipos, PAPEL, TIPO, SITUACAO, SINAL, UFS } from './ui.js';
import { criarJuridico } from './juridico.js';

const conteudo = document.getElementById('conteudo');
const topo = document.getElementById('topo');
let api, eu = null, atual = null;
const juridico = criarJuridico({ api: () => api, fazer: (...a) => fazer(...a), ir: (...a) => ir(...a) });

const TELAS = {
  convites: ['Convites', telaConvites], meus: ['Meus casos', telaMeusCasos], disponibilidade: ['Disponibilidade', telaDisponibilidade],
  fila: ['Fila', telaFila], equipe: ['Equipe', telaEquipe], acessos: ['Registro de acessos', telaAcessos], numeros: ['Estatísticas', telaNumeros], situacao: ['Situação do portal', telaSituacao],
  pessoas: ['Pessoas apontadas', juridico.telaPessoas], mapa: ['Mapa de conexões', juridico.telaMapa], dossies: ['Dossiês', juridico.telaDossies],
};
const MENU = { psicologia: ['convites', 'meus', 'disponibilidade'], juridico: ['convites', 'meus', 'disponibilidade'],
  triagem: ['fila'], coordenacao: ['fila', 'equipe', 'acessos', 'numeros', 'situacao'], divulgacao: ['numeros'] };
// Telas que se abrem a partir de outra: [função, aba que fica marcada]
const DETALHES_DE = { caso: [telaCaso, 'fila'], dossie: [juridico.telaDossie, 'dossies'] };
const menu = () => [...MENU[eu.papel], ...(eu.dossie ? ['pessoas', 'mapa', 'dossies'] : [])];

// ───────────── Navegação: o endereço nunca muda, para não guardar nada no histórico ─────────────

// Ao recarregar a mesma tela, mantém rolagem, blocos abertos e foco no mesmo controle.
let foco = null;
conteudo.addEventListener('click', (e) => { foco = e.target.closest('button, input, select, textarea') ?? foco; }, true);
const nome = (el) => el.tagName + (el.labels?.[0]?.textContent ?? el.getAttribute('aria-label') ?? el.textContent);
const marca = (el) => { const [tag, n] = [el.tagName, nome(el)]; const achar = () => [...conteudo.querySelectorAll(tag)].filter((x) => nome(x) === n); const i = achar().indexOf(el); return () => achar()[i]; };
function guardarLugar() {
  const abertos = [...conteudo.querySelectorAll('details[open] > summary')].map(marca);
  const alvo = foco && conteudo.contains(foco) && foco.tagName !== 'H1' ? marca(foco) : null;
  const y = window.scrollY;
  return () => {
    for (const achar of abertos) { const n = achar(); if (n) n.parentElement.open = true; }
    const n = alvo?.();
    if (n) n.focus({ preventScroll: true });
    window.scrollTo(0, y);
  };
}

function mostrar(titulo, ...corpo) {
  conteudo.className = eu?.situacao === 'ativo' ? '' : 'estreito';
  const h1 = h('h1', { tabindex: '-1' }, titulo);
  conteudo.replaceChildren(h1, ...corpo.flat().filter(Boolean));
  document.title = `${titulo} | Círculo Seguro`;
  h1.focus();
  window.scrollTo(0, 0);
}

function desenharTopo() {
  const itens = eu?.situacao === 'ativo' ? menu() : [];
  const ativa = DETALHES_DE[atual?.tela]?.[1] ?? atual?.tela;
  topo.replaceChildren(
    h('header', {}, api.demo && h('p', { classe: 'faixa-demo' }, 'Demonstração com dados fictícios. Nada aqui é real nem fica salvo.'),
      h('div', { classe: 'barra' }, h('strong', {}, 'Círculo Seguro'),
      eu && h('span', { classe: 'quem' }, `${eu.nome}, ${PAPEL[eu.papel]}`),
      atual && h('button', { type: 'button', onclick: () => sair() }, 'Sair'))),
    ...(itens.length > 1 ? [h('nav', { 'aria-label': 'Seções' }, itens.map((t) =>
      h('button', { type: 'button', 'aria-current': t === ativa && 'page', onclick: () => ir(t) }, TELAS[t][0])))] : []));
}

let pedido = 0;
async function ir(tela, arg, { historico = true } = {}) {
  const meu = ++pedido;
  try {
    const partes = DETALHES_DE[tela] ? await DETALHES_DE[tela][0](arg) : await TELAS[tela][1]();
    if (meu !== pedido || !eu) return; // outra tela foi pedida, ou a pessoa saiu
    const voltarAoLugar = atual?.tela === tela && atual.arg === arg && !historico ? guardarLugar() : null;
    if (historico) history.pushState({ tela, arg }, '');
    atual = { tela, arg };
    desenharTopo();
    mostrar(...partes);
    voltarAoLugar?.();
  } catch (e) {
    if (meu !== pedido) return;
    avisar(e.message);
    if (/código de verificação/.test(e.message)) sair(e.message);
    else if (DETALHES_DE[tela]) ir(DETALHES_DE[tela][1], undefined, { historico: false });
  }
}
const recarregar = () => ir(atual.tela, atual.arg, { historico: false });
const fazer = async (fn, args, ok) => { await api.rpc(fn, args); await recarregar(); avisar(ok); };
window.addEventListener('popstate', (e) => { if (eu?.situacao === 'ativo' && e.state?.tela) ir(e.state.tela, e.state.arg, { historico: false }); });

async function sair(motivo) {
  pedido++;
  eu = null; atual = null; foco = null;
  avisar('');
  document.querySelectorAll('dialog').forEach((d) => d.close());
  conteudo.replaceChildren();
  try { await api.sair(); } catch { /* a sessão local já foi descartada */ }
  await seguir();
  if (motivo) avisar(motivo);
}

// Depois de cada passo do acesso, decide a próxima tela.
async function seguir() {
  const etapa = await api.etapa();
  if (etapa !== 'dentro') { eu = null; atual = etapa === 'entrar' ? null : {}; desenharTopo(); return ACESSO[etapa](); }
  eu = await api.rpc('cs_meu_perfil');
  atual = {};
  desenharTopo();
  if (!eu) return telaCadastro();
  if (eu.situacao === 'ativo') return ir(MENU[eu.papel][0]);
  const textos = {
    pendente: ['Cadastro em análise', 'A coordenação vai conferir seu registro, marcar uma entrevista, checar conflito de interesse e enviar o termo de sigilo. Até lá, você não tem acesso a nenhum caso.'],
    suspenso: ['Acesso suspenso', 'Seu acesso está suspenso. Fale com a coordenação se tiver dúvidas.'],
    recusado: ['Cadastro não aprovado', 'Seu cadastro não foi aprovado desta vez. Fale com a coordenação se tiver dúvidas.'],
  }[eu.situacao];
  mostrar(textos[0], h('p', {}, textos[1]));
}

// ───────────── Acesso ─────────────

const senhaNova = () => campo('Crie uma senha', 'senha', { tipo: 'password', autocomplete: 'new-password', required: true, minlength: 12, ajuda: 'Pelo menos 12 caracteres. Uma frase curta funciona bem.' });
const codigo = () => campo('Código de 6 números', 'codigo', { inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: 6, required: true, ajuda: api.demo ? 'Na demonstração, use 000000.' : undefined });
const voltarAoAcesso = () => botao('Voltar para o acesso', () => ACESSO.entrar(), 'link');

const ACESSO = {
  entrar() {
    if (api.demo) return mostrar('Área da equipe', h('div', { classe: 'folha' }, formulario(
      campo('Entrar como', 'email', { opcoes: api.contas.map((c) => [c.email, c.rotulo]) }), 'Entrar',
      async (d) => { await api.entrar(d.email); await seguir(); })));
    mostrar('Área da equipe', h('p', {}, 'Acesso para voluntários, triagem e coordenação.'),
      h('div', { classe: 'folha' }, formulario([
        campo('E-mail', 'email', { tipo: 'email', autocomplete: 'username', required: true }),
        campo('Senha', 'senha', { tipo: 'password', autocomplete: 'current-password', required: true })], 'Entrar',
      async (d) => { await api.entrar(d.email, d.senha); await seguir(); })),
      h('p', {}, botao('Esqueci a senha', () => ACESSO.esqueci(), 'link')),
      h('p', {}, botao('Quero ser voluntário', () => ACESSO.criar(), 'link')),
      h('p', { classe: 'suave' }, 'Esta área não recebe pedidos de ajuda. Em emergência, ligue 190.'));
  },
  criar() {
    mostrar('Criar conta de voluntário', h('p', {}, 'Primeiro você cria a conta. Depois preenche o cadastro, que a coordenação analisa.'),
      h('div', { classe: 'folha' }, formulario([campo('E-mail', 'email', { tipo: 'email', autocomplete: 'username', required: true }), senhaNova()], 'Criar conta',
        async (d) => {
          await api.criarConta(d.email, d.senha);
          mostrar('Confira seu e-mail', h('p', {}, 'Se o endereço puder ser usado, você vai receber um link para confirmar a conta. Abra o link e entre com sua senha.'), voltarAoAcesso());
        })), voltarAoAcesso());
  },
  esqueci() {
    mostrar('Trocar a senha', h('div', { classe: 'folha' }, formulario(campo('E-mail da conta', 'email', { tipo: 'email', autocomplete: 'username', required: true }), 'Enviar link',
      async (d) => {
        await api.pedirNovaSenha(d.email);
        mostrar('Confira seu e-mail', h('p', {}, 'Se houver uma conta com este endereço, o link para trocar a senha chega em alguns minutos.'), voltarAoAcesso());
      })), voltarAoAcesso());
  },
  'nova-senha'() {
    mostrar('Escolha a nova senha', h('div', { classe: 'folha' }, formulario(senhaNova(), 'Trocar senha', async (d) => { await api.trocarSenha(d.senha); await seguir(); avisar('Senha trocada.'); })));
  },
  async 'cadastrar-2f'() {
    const f = await api.iniciar2f();
    mostrar('Proteja sua conta', h('p', {}, 'Além da senha, você vai usar um código gerado no seu celular. É obrigatório para toda a equipe.'),
      h('div', { classe: 'folha' }, h('ol', {}, h('li', {}, 'Instale um aplicativo autenticador no celular, se ainda não tiver.'),
        h('li', {}, 'No aplicativo, escolha adicionar conta e leia o código abaixo.'), h('li', {}, 'Digite aqui os 6 números que aparecerem.')),
      f.qr && h('img', { classe: 'qr', src: f.qr, alt: 'Código QR para o aplicativo autenticador. Se não puder ler, use a chave em texto.' }),
      h('h2', {}, 'Se a câmera não ler'), h('p', {}, 'No aplicativo, toque em + e em "Inserir chave de configuração". Dê o nome "Equipe", digite a chave abaixo e escolha o tipo "Baseado em tempo".'),
      h('p', { classe: 'segredo' }, f.segredo.match(/.{1,4}/g).join(' ')), h('p', { classe: 'suave' }, 'Não mostre o código nem a chave a ninguém, e não envie foto desta tela.'),
      formulario(codigo(), 'Confirmar', async (d) => { await api.verificar(d.codigo, f.id); await seguir(); })));
  },
  codigo() {
    mostrar('Código de verificação', h('p', {}, 'Abra o aplicativo autenticador no celular e digite o código do portal.'),
      h('div', { classe: 'folha' }, formulario(codigo(), 'Continuar', async (d) => { await api.verificar(d.codigo); await seguir(); })),
      h('p', { classe: 'suave' }, 'Perdeu o celular? Fale com a coordenação para refazer a verificação.'));
  },
};

function telaCadastro() {
  const reg = campo('CRP ou OAB', 'p_registro', { ajuda: 'Só para psicologia e jurídico. Inclua a região ou UF.', maxlength: 40 });
  mostrar('Cadastro de voluntário', h('p', {}, 'Só a coordenação lê estas respostas.'), h('div', { classe: 'folha' }, formulario([
    campo('Nome completo', 'p_nome', { required: true, minlength: 2, maxlength: 120, autocomplete: 'name' }),
    campo('Área', 'p_papel', { opcoes: ['psicologia', 'juridico', 'triagem', 'divulgacao'].map((p) => [p, PAPEL[p]]) }),
    reg,
    campo('Telefone ou outro contato', 'p_contato', { required: true, minlength: 5, maxlength: 160 }),
    campo('Cidade', 'p_cidade', { required: true, minlength: 2, maxlength: 80 }),
    campo('UF', 'p_uf', { opcoes: [['', 'Escolha'], ...UFS.map((u) => [u, u])], required: true }),
    campo('Experiência', 'p_experiencia', { linhas: 3, maxlength: 1500, ajuda: 'Formação e trabalho com pessoas em situação de violência, se houver.' }),
    campo('Dias e horários disponíveis', 'p_disponibilidade', { linhas: 2, maxlength: 400 }),
    campo('Quantos casos pode atender ao mesmo tempo', 'p_limite', { tipo: 'number', min: 0, max: 20, valor: 2, required: true }),
    campo('Vínculos com grupos ou pessoas do meio mágico', 'p_vinculos', { linhas: 3, required: true, minlength: 2, maxlength: 1500, ajuda: 'Atuais ou antigos. Serve para evitar conflito de interesse; ter vínculo não elimina ninguém. Se não houver, escreva "Nenhum".' }),
    marcar('Entendo que não posso oferecer nem vender serviços espirituais a quem for atendido.', { required: true }),
  ], 'Enviar cadastro', async (d) => {
    await api.rpc('cs_enviar_cadastro', { ...d, p_limite: Number(d.p_limite) });
    await seguir();
  })));
}

// ───────────── Voluntários ─────────────

const resumoDoCaso = (c) => pares([['Tipo', tipos(c.categorias)], ['UF', c.uf ?? 'Não informada'], ['Área', PAPEL[c.area]]]);

async function telaConvites() {
  const l = await api.rpc('cs_meus_convites');
  return ['Convites', h('p', {}, 'Você vê só um resumo. O contato aparece depois do seu aceite e da concordância da pessoa.'),
    ...(l.length ? l.map((c) => h('section', { classe: 'folha', 'aria-label': 'Convite ' + c.codigo },
      h('h2', {}, prioridade(c.prioridade), ' ', c.codigo), h('p', {}, c.resumo), resumoDoCaso(c),
      h('p', {}, h('strong', {}, 'Responda até ' + data(c.prazo_em)), '. Depois disso, o caso volta para a fila.'),
      h('p', { classe: 'suave' }, 'Conhece alguém envolvido ou tem outro conflito? Recuse. Não é preciso explicar.'),
      h('div', { classe: 'linha' },
        botao('Aceitar', () => fazer('cs_responder_convite', { p_id: c.id, p_aceita: true }, 'Convite aceito. Falta a concordância da pessoa.')),
        botao('Recusar', async () => {
          if (await confirmar('Recusar o convite?', 'O caso volta para a fila e será oferecido a outra pessoa.', 'Recusar'))
            await fazer('cs_responder_convite', { p_id: c.id, p_aceita: false }, 'Convite recusado.');
        }, 'claro')))) : [h('div', { classe: 'folha' }, h('p', {}, 'Nenhum convite no momento. Mantenha sua disponibilidade em dia para receber novos.'))])];
}

const mostrarContato = (c) => !c ? h('p', {}, 'Esta pessoa escolheu ficar anônima. A conversa é feita pela triagem, nas mensagens do caso.') : pares([['Chamar de', c.apelido], ['Contato', c.contato], ['Forma', c.forma || 'Não informada'], ['Horário', c.horario || 'Não informado']]);

async function telaMeusCasos() {
  const l = await api.rpc('cs_meus_casos');
  return ['Meus casos', h('p', { classe: 'nota' }, 'Registros do atendimento ficam com você, conforme as regras da sua profissão. Não escreva detalhes do caso em mensagens nem em ferramentas de IA.'),
    ...(l.length ? l.map((c) => {
      const lugar = h('div', { 'aria-live': 'polite' });
      return h('section', { classe: 'folha', 'aria-label': 'Caso ' + c.codigo }, h('h2', {}, prioridade(c.prioridade), ' ', c.codigo),
        h('p', {}, h('strong', {}, SITUACAO[c.situacao])), h('p', {}, c.resumo), resumoDoCaso(c),
        c.situacao === 'aceito' ? h('p', { classe: 'suave' }, 'A triagem vai perguntar à pessoa se ela concorda. O contato aparece aqui depois disso.')
          : !c.apoio ? h('p', { classe: 'erro' }, 'A pessoa retirou o consentimento de apoio. Não faça novos contatos e fale com a coordenação.')
          : [lugar, h('div', { classe: 'linha' },
              botao('Ver contato', async () => lugar.replaceChildren(mostrarContato(await api.rpc('cs_contato_do_meu_caso', { p_id: c.id })), h('p', { classe: 'suave' }, 'Este acesso foi registrado.'))),
              botao('Concluir atendimento', async () => {
                if (await confirmar('Concluir o atendimento?', 'Você deixa de ver o contato desta pessoa. A coordenação é informada na fila.', 'Concluir'))
                  await fazer('cs_concluir_atendimento', { p_id: c.id }, 'Atendimento concluído.');
              }, 'claro'))]);
    }) : [h('div', { classe: 'folha' }, h('p', {}, 'Você ainda não tem casos. Quando aceitar um convite, ele aparece aqui.'))])];
}

async function telaDisponibilidade() {
  const p = await api.rpc('cs_meu_perfil');
  return ['Disponibilidade', h('div', { classe: 'folha' }, formulario([
    marcar('Posso receber novos convites', { name: 'disponivel', checked: p.disponivel }),
    campo('Quantos casos pode atender ao mesmo tempo', 'limite', { tipo: 'number', min: 0, max: 20, required: true, valor: p.limite_casos }),
    campo('Dias e horários', 'quando', { linhas: 2, maxlength: 400, valor: p.disponibilidade }),
    campo('Vínculos com grupos ou pessoas do meio mágico', 'vinculos', { linhas: 3, required: true, minlength: 2, maxlength: 1500, valor: p.vinculos, ajuda: 'Mantenha atualizado. A coordenação confere a cada novo caso.' }),
  ], 'Salvar', async (d) => fazer('cs_minha_disponibilidade', { p_disponivel: d.disponivel === 'on', p_limite: Number(d.limite), p_disponibilidade: d.quando, p_vinculos: d.vinculos }, 'Disponibilidade salva.')))];
}

// ───────────── Triagem e coordenação ─────────────

function proximoPasso(c) {
  if (c.menor_de_18) return 'Menor de 18: siga o protocolo próprio';
  if (c.prioridade === 'P0') return c.p0_assumido ? 'Alerta assumido pela coordenação' : 'Coordenação precisa assumir agora';
  if (!c.confirmada) return 'Confirmar prioridade';
  return c.areas.map((a) => {
    const e = c.encaminhamentos.filter((x) => x.area === a);
    const ativo = e.find((x) => x.situacao !== 'concluido') ?? e[0];
    return `${PAPEL[a]}: ${ativo ? SITUACAO[ativo.situacao].toLowerCase() : 'falta convidar'}`;
  }).join('. ');
}

// Exclusão definitiva: só de casos encerrados, digitando o código.
// O prazo é o prometido na página de privacidade (publico/config.js).
const PRAZO_DIAS = 90;
const vencimento = (c) => new Date(new Date(c.encerrado_em).getTime() + PRAZO_DIAS * 864e5);
const vencido = (c) => vencimento(c) <= new Date();
const encerrados = (l) => l.length > 0 && h('details', { classe: 'folha encerrados', open: l.some(vencido) }, h('summary', {}, `Casos encerrados que ainda guardam dados (${l.length})${l.some(vencido) ? `. Prazo vencido: ${l.filter(vencido).length}` : ''}`),
  h('p', {}, 'Exclua quando a pessoa pedir ou quando terminar o prazo de 90 dias, prometido na página de privacidade. Confira antes com o jurídico se há obrigação de guardar.'),
  h('ul', { classe: 'itens' }, l.map((c) => h('li', {}, h('h3', {}, c.codigo), h('p', {}, vencido(c) && h('strong', {}, 'Prazo vencido. '), `Encerrado em ${data(c.encerrado_em)}. Excluir até ${data(vencimento(c))}.`), h('details', {}, h('summary', { 'aria-label': 'Excluir dados do caso ' + c.codigo }, 'Excluir dados'),
    h('p', {}, h('strong', {}, 'Não dá para desfazer.'), ' Apaga nome, contato, relato, pessoa apontada, mensagens e o código da pessoa.'),
    formulario(campo('Digite ' + c.codigo + ' para confirmar', 'codigo', { required: true, autocomplete: 'off' }), 'Excluir para sempre', (d) => fazer('cs_excluir_dados', { p_caso: c.id, p_codigo: d.codigo }, 'Dados excluídos.')))))));

async function telaFila() {
  const [l, fim] = await Promise.all([api.rpc('cs_fila'), eu.papel === 'coordenacao' ? api.rpc('cs_encerrados') : []]);
  const alertas = l.filter((c) => c.prioridade === 'P0' && !c.p0_assumido);
  return ['Fila de casos',
    alertas.length > 0 && h('section', { classe: 'alerta', 'aria-label': 'Alerta de risco imediato' },
      h('h2', {}, alertas.length === 1 ? 'Há 1 caso com risco imediato sem responsável' : `Há ${alertas.length} casos com risco imediato sem responsável`),
      h('p', {}, 'Não espere voluntário. Se houver perigo agora, oriente a pessoa a ligar 190.'),
      h('div', { classe: 'linha' }, alertas.map((c) => botao('Abrir ' + c.codigo, () => ir('caso', c.id))))),
    l.length ? h('ol', { classe: 'fila' }, l.map((c) => h('li', {},
      h('div', { classe: 'pri ' + c.prioridade }, c.prioridade),
      h('div', { classe: 'corpo' }, h('div', {}, h('h2', {}, c.codigo), h('p', {}, h('strong', {}, proximoPasso(c))),
        h('p', { classe: 'suave' }, `${tipos(c.categorias)}. ${c.uf ?? 'UF não informada'}, chegou ${ha(c.criado_em)}.${c.confirmada ? '' : ' Prioridade sugerida pelo sistema.'}`)),
      h('button', { type: 'button', classe: 'claro', 'aria-label': 'Abrir ' + c.codigo, onclick: () => ir('caso', c.id) }, 'Abrir')))))
      : h('div', { classe: 'folha' }, h('p', {}, 'Nenhum caso aberto.')), encerrados(fim)];
}

const QUEM = { vitima: 'A pessoa que viveu isso', testemunha: 'Testemunha', terceiro: 'Alguém contando por outra pessoa' };
const DETALHES = { quando: 'Quando', onde: 'Onde', testemunhas: 'Quem viu ou sabe', bo: 'B.O.', provas: 'O que guardou', valor: 'Valor', datas: 'Datas dos pagamentos', pagamento: 'Forma de pagamento', prometido: 'O que foi prometido', comprovantes: 'Comprovantes' };
const DE_QUEM = { mensagem: 'A pessoa escreveu', adendo: 'A pessoa acrescentou ao relato', pedido_dados: 'Pedido sobre os dados: levar à coordenação' };

// Relato e mensagens só abrem a pedido, porque cada leitura fica registrada.
function relatoEMensagens(id) {
  const lugar = h('div', { 'aria-live': 'polite' });
  const abrir = async () => {
    const x = await api.rpc('cs_relato', { p_caso: id });
    lugar.replaceChildren(...[
      x.relato && [h('h3', {}, 'Relato original'), pares([['Quem conta', QUEM[x.relato.quem]], ...Object.entries(DETALHES).filter(([k]) => x.relato.detalhes[k]).map(([k, t]) => [t, x.relato.detalhes[k]])]),
        h('p', { classe: 'texto' }, x.relato.texto || 'A pessoa não escreveu texto.')],
      x.tem_apontado && h('p', { classe: 'nota' }, 'Há dados de pessoa apontada. Só o jurídico autorizado vê, e só se a vítima autorizou o dossiê.'),
      h('h3', {}, 'Mensagens'),
      x.mensagens.length ? h('ul', { classe: 'mensagens' }, x.mensagens.map((m) => h('li', { classe: m.autor }, h('p', {}, h('strong', {}, m.autor === 'equipe' ? `Equipe (${m.quem})` : DE_QUEM[m.tipo]), ', ' + data(m.em)), h('p', { classe: 'texto' }, m.texto)))) : h('p', {}, 'Nenhuma mensagem ainda.'),
      formulario(campo('Escrever para a pessoa', 'texto', { linhas: 3, required: true, maxlength: 5000, ajuda: 'Ela lê no portal, com o código. Outra pessoa pode estar olhando: não escreva detalhes do caso.' }), 'Enviar mensagem',
        async (d) => { await api.rpc('cs_enviar_mensagem', { p_caso: id, p_texto: d.texto }); await abrir(); avisar('Mensagem enviada.'); }),
    ].flat().filter(Boolean));
  };
  lugar.append(botao('Abrir relato e mensagens', abrir));
  return h('section', { classe: 'folha' }, h('h2', {}, 'Relato e mensagens'), h('p', { classe: 'suave' }, 'Abra só se precisar. A leitura fica registrada com seu nome.'), lugar);
}

const MOTIVOS = [['primeiro_contato', 'Primeiro contato'], ['concordancia', 'Perguntar se concorda com o voluntário'], ['retorno', 'Retorno combinado'], ['emergencia', 'Emergência']];

async function telaCaso(id) {
  const c = await api.rpc('cs_caso', { p_caso: id });
  const coord = eu.papel === 'coordenacao';
  const p = c.prioridade ?? c.prioridade_sugerida;
  const contato = h('div', { 'aria-live': 'polite' });
  const semDono = p === 'P0' && !c.p0_assumido_em;
  const ativos = c.encaminhamentos.filter((e) => ['proposto', 'aceito', 'em_atendimento'].includes(e.situacao));

  const convite = coord && !c.encerrado_em && c.prioridade && p !== 'P0' && !c.menor_de_18 && c.areas.filter((a) => !ativos.some((e) => e.area === a)).map((a) => {
    const lugar = h('div', { 'aria-live': 'polite' });
    return h('div', {}, h('h3', {}, PAPEL[a]), botao('Ver voluntários sugeridos', async () => {
      const s = await api.rpc('cs_sugerir', { p_caso: id, p_area: a });
      lugar.replaceChildren(s.length ? h('ul', { classe: 'itens' }, s.map((v) => {
        const ok = h('input', { type: 'checkbox' });
        return h('li', {}, h('h3', {}, v.nome), pares([['UF', v.uf + (v.mesma_uf ? ', a mesma do caso' : '')], ['Casos', `${v.carga} de ${v.limite}`], ['Horários', v.disponibilidade || 'Não informados'], ['Vínculos', v.vinculos]]),
          h('label', { classe: 'marcar' }, ok, h('span', {}, 'Conferi os vínculos e não há conflito com este caso')),
          botao('Convidar', () => fazer('cs_propor', { p_caso: id, p_voluntario: v.id, p_conflito_conferido: ok.checked }, 'Convite enviado.')));
      })) : h('p', {}, 'Ninguém disponível nesta área sem conflito e com vaga.'));
    }, 'claro'), lugar);
  });

  return [`Caso ${c.codigo}`,
    h('p', { classe: 'cabeca linha' }, prioridade(p), c.prioridade ? `Confirmada por ${c.confirmada_por ?? 'equipe'}.` : 'Sugerida pelo sistema. Falta confirmar.', c.encerrado_em && ' Caso encerrado.', h('button', { type: 'button', classe: 'link', onclick: () => ir('fila') }, 'Voltar para a fila')),
    p === 'P0' && h('section', { classe: 'alerta', 'aria-label': 'Risco imediato' }, h('h2', {}, 'Risco imediato'),
      h('p', {}, 'Se houver perigo agora, a orientação é ligar 190. A coordenação faz o contato, sem esperar voluntário.'),
      semDono ? (coord ? botao('Assumir este alerta', () => fazer('cs_assumir_p0', { p_caso: id }, 'Você assumiu este alerta.')) : h('p', {}, 'Avise a coordenação por telefone agora.'))
        : h('p', {}, `Assumido por ${c.p0_assumido_por} em ${data(c.p0_assumido_em)}.`)),
    c.menor_de_18 && h('section', { classe: 'alerta', 'aria-label': 'Menor de 18' }, h('h2', {}, 'Menor de 18'),
      h('p', {}, 'Não peça relato nem envie convite. Oriente o Disque 100 e o Conselho Tutelar, e siga o protocolo. [VALIDAR COM ADVOGADA] [VALIDAR COM PSICÓLOGA]')),
    p === 'P1' && h('p', { classe: 'nota' }, 'Em violência sexual recente, oriente procurar o SUS o quanto antes: não é preciso B.O. Para mulheres, também o Ligue 180. Se houve Pix recente, oriente falar com o banco e pedir a devolução pelo MED.'),
    !c.consentimentos.apoio && h('p', { classe: 'erro' }, 'Sem consentimento de apoio. Não faça contato para atendimento.'),
    h('div', { classe: 'colunas' },
      h('div', {},
        relatoEMensagens(id),
        h('section', { classe: 'folha' }, h('h2', {}, 'Resumo mínimo'), formulario(
          campo('O que o voluntário vai ler antes de aceitar', 'resumo', { linhas: 4, maxlength: 400, valor: c.resumo_minimo, ajuda: 'Sem nome, apelido, cidade, grupo, pessoa apontada ou detalhes do ocorrido.' }), 'Salvar resumo',
          async (d) => fazer('cs_salvar_resumo', { p_caso: id, p_resumo: d.resumo }, 'Resumo salvo.'))),
        h('section', { classe: 'folha' }, h('h2', {}, 'Encaminhamentos'),
          c.encaminhamentos.length > 0 && h('ul', { classe: 'itens' }, c.encaminhamentos.map((e) => h('li', {}, h('h3', {}, e.voluntario),
            h('p', {}, `${PAPEL[e.area]}. ${SITUACAO[e.situacao]}${e.situacao === 'proposto' ? ', responde até ' + data(e.prazo_em) : ''}.`),
            e.situacao === 'aceito' && h('div', { classe: 'linha' },
              botao('A vítima concordou', () => fazer('cs_registrar_concordancia', { p_id: e.id, p_concorda: true }, 'Contato liberado para o voluntário.')),
              botao('Não concordou', () => fazer('cs_registrar_concordancia', { p_id: e.id, p_concorda: false }, 'Caso de volta à fila.'), 'claro'))))),
          convite, !convite && !c.encaminhamentos.length && h('p', { classe: 'suave' }, coord ? 'O convite fica disponível depois de confirmar uma prioridade de P1 a P3.' : 'A coordenação escolhe quem convidar.'))),
      h('div', {},
        h('section', { classe: 'folha' }, h('h2', {}, 'Dados do caso'), pares([['Origem', (c.origem === 'relato' ? 'Relato' : 'Pedido de ajuda') + (c.anonimo ? ' anônimo' : '')], ['Sinais', c.sinais.map((s) => SINAL[s]).join('; ') || 'Nenhum informado'], ['Tipo', tipos(c.categorias)], ['UF', c.uf ?? 'Não informada'], ['Ajuda pedida', c.areas.map((a) => PAPEL[a]).join(' e ')], ['Chegou em', data(c.criado_em)],
          ['Apoio', c.consentimentos.apoio ? 'Consentiu' : 'Sem consentimento'], ['Dossiê para autoridades', c.consentimentos.dossie ? 'Consentiu' : 'Sem consentimento'], ['Conteúdo público', c.consentimentos.publico ? 'Consentiu' : 'Sem consentimento']])),
        h('section', { classe: 'folha' }, h('h2', {}, 'Prioridade'), formulario(campo('Prioridade confirmada', 'p', { valor: p, opcoes: [['P0', 'P0: risco imediato'], ['P1', 'P1: violência recente, ameaça ou perda em andamento'], ['P2', 'P2: sofrimento intenso ou prazo próximo'], ['P3', 'P3: demais casos']] }),
          'Confirmar prioridade', async (d) => fazer('cs_confirmar_prioridade', { p_caso: id, p_prioridade: d.p }, 'Prioridade confirmada.'))),
        h('section', { classe: 'folha' }, h('h2', {}, 'Contato da pessoa'), h('p', { classe: 'suave' }, 'Cada consulta fica registrada com seu nome e o motivo.'), contato,
          formulario(campo('Motivo', 'motivo', { opcoes: MOTIVOS }), 'Ver contato', async (d) => { contato.replaceChildren(mostrarContato(await api.rpc('cs_contato_do_caso', { p_caso: id, p_motivo: d.motivo }))); })),
        coord && h('section', { classe: 'folha' }, h('details', {}, h('summary', {}, 'Impedimentos da equipe'),
          h('p', { classe: 'suave' }, 'Marque quem é citado no caso ou tem conflito. O caso some para essa pessoa, sem aviso do motivo.'),
          c.equipe.map((x) => marcar(`${x.nome}, ${PAPEL[x.papel]}`, { checked: x.impedido, onchange: async (ev) => {
            const cx = ev.currentTarget, novo = cx.checked;
            try {
              if (!await confirmar(novo ? 'Marcar impedimento?' : 'Retirar impedimento?', novo ? `${x.nome} deixa de ver este caso, e qualquer atendimento dessa pessoa nele é interrompido.` : `${x.nome} volta a poder ver este caso.`, novo ? 'Marcar' : 'Retirar')) cx.checked = !novo;
              else await fazer('cs_marcar_impedimento', { p_caso: id, p_perfil: x.id, p_impedido: novo }, novo ? 'Impedimento marcado.' : 'Impedimento retirado.');
            } catch (e) { cx.checked = !novo; avisar(e.message); }
          } })))),
        coord && !c.encerrado_em && h('p', {}, botao('Encerrar caso', async () => {
          if (await confirmar('Encerrar o caso?', 'Os atendimentos em aberto são interrompidos e o caso sai da fila.', 'Encerrar caso', 'perigo')) { await api.rpc('cs_encerrar_caso', { p_caso: id }); await ir('fila'); avisar('Caso encerrado.'); }
        }, 'perigo'))))];
}

// ───────────── Administração ─────────────

const SIT_PERFIL = { pendente: 'Aguardando aprovação', ativo: 'Equipe ativa', suspenso: 'Suspensos', recusado: 'Não aprovados' };

async function telaEquipe() {
  const l = await api.rpc('cs_equipe');
  const decidir = (x, s, titulo, texto, sim, ok) => async () => {
    if (await confirmar(titulo, texto, sim, s === 'ativo' ? undefined : 'perigo')) await fazer('cs_decidir', { p_perfil: x.id, p_situacao: s }, ok);
  };
  const pessoa = (x) => {
    const etapas = [['registro', 'Registro profissional conferido no conselho'], ['entrevista', 'Entrevista feita'], ['conflito', 'Conflito de interesse checado'], ['termo', 'Termo de sigilo assinado']]
      .filter(([e]) => e !== 'registro' || ['psicologia', 'juridico'].includes(x.papel));
    const conferindo = ['pendente', 'suspenso'].includes(x.situacao) && x.contato && !x.sou_eu;
    const pronto = x.papel === 'coordenacao' || etapas.every(([e]) => x[e + '_ok']);
    return h('li', {}, h('h3', {}, x.nome, x.sou_eu && ' (você)'), h('p', {}, PAPEL[x.papel]),
      x.contato && h('details', { open: x.situacao === 'pendente' }, h('summary', {}, 'Ver cadastro'), pares([x.registro && ['Registro', x.registro], ['Contato', x.contato], ['Local', `${x.cidade}, ${x.uf}`],
        ['Experiência', x.experiencia || 'Não informada'], ['Horários', x.disponibilidade || 'Não informados'], ['Vínculos', x.vinculos]])),
      conferindo && h('fieldset', { classe: 'campo' }, h('legend', {}, 'Conferência'), etapas.map(([e, t]) => marcar(t, { checked: x[e + '_ok'], onchange: async (ev) => {
        const cx = ev.currentTarget;
        try { await fazer('cs_conferir', { p_perfil: x.id, p_etapa: e, p_ok: cx.checked }, 'Conferência salva.'); } catch (er) { cx.checked = !cx.checked; avisar(er.message); }
      } }))),
      x.papel === 'juridico' && x.situacao === 'ativo' && h('p', {}, x.dossie ? 'Autorizada a ver pessoas apontadas e preparar dossiês.' : 'Sem acesso a pessoas apontadas.'),
      !x.sou_eu && h('div', { classe: 'linha' },
        x.papel === 'juridico' && x.situacao === 'ativo' && botao(x.dossie ? 'Retirar autorização de dossiês' : 'Autorizar dossiês', async () => {
          if (await confirmar(x.dossie ? 'Retirar a autorização?' : 'Autorizar o acesso?', x.dossie ? `${x.nome} deixa de ver pessoas apontadas, mapa e dossiês.` : `${x.nome} passa a ver nomes de pessoas apontadas e relatos com autorização para dossiê.`, x.dossie ? 'Retirar' : 'Autorizar'))
            await fazer('cs_autorizar_juridico', { p_perfil: x.id, p_autoriza: !x.dossie }, x.dossie ? 'Autorização retirada.' : 'Autorização dada.');
        }, 'claro'),
        ['pendente', 'suspenso'].includes(x.situacao) && (pronto ? botao(x.situacao === 'pendente' ? 'Aprovar' : 'Reativar', decidir(x, 'ativo', 'Liberar o acesso?', `${x.nome} passa a acessar o portal como ${PAPEL[x.papel]}.`, 'Liberar acesso', 'Acesso liberado.')) : h('p', { classe: 'suave' }, 'A aprovação aparece quando todas as etapas estiverem marcadas.')),
        x.situacao === 'pendente' && botao('Não aprovar', decidir(x, 'recusado', 'Não aprovar o cadastro?', `${x.nome} não terá acesso ao portal.`, 'Não aprovar', 'Cadastro não aprovado.'), 'perigo'),
        x.situacao === 'ativo' && botao('Suspender acesso', decidir(x, 'suspenso', 'Suspender o acesso?', `${x.nome} perde o acesso na hora. Os casos dessa pessoa voltam para a fila.`, 'Suspender', 'Acesso suspenso.'), 'perigo')));
  };
  return ['Equipe', Object.entries(SIT_PERFIL).map(([s, t]) => {
    const g = l.filter((x) => x.situacao === s);
    return g.length > 0 && h('section', { classe: 'folha' }, h('h2', {}, `${t} (${g.length})`), h('ul', { classe: 'itens' }, g.map(pessoa)));
  }).filter(Boolean)].flat();
}

const ACAO = { conexoes_abertas: 'Abriu pessoas apontadas ou mapa', dado_relatado: 'Marcou dado como relatado', dado_documentado: 'Marcou dado como documentado', dado_encaminhado: 'Marcou dado como encaminhado', dado_descartado: 'Marcou dado como descartado',
  pessoas_juntadas: 'Juntou relatos na mesma pessoa apontada', pessoas_diferentes: 'Anotou que são pessoas diferentes', pessoa_separada: 'Separou relato de pessoa apontada', dossie_criado: 'Preparou dossiê', dossie_revisado: 'Abriu dossiê para revisão',
  dossie_aprovado: 'Aprovou dossiê', dossie_exportado: 'Abriu dossiê aprovado', juridico_autorizado: 'Autorizou dossiês', juridico_desautorizado: 'Retirou autorização de dossiês', dados_excluidos: 'Excluiu os dados do caso',
  revisao_registrada: 'Registrou uma revisão', revisao_desfeita: 'Desfez uma revisão', telegram_ligado: 'Ligou o Telegram', alerta_teste: 'Enviou alerta de teste', alerta_confirmado: 'Confirmou que o alerta chega',
  relato_lido: 'Abriu relato e mensagens', mensagem_enviada: 'Escreveu para a pessoa', autorizacao_dada: 'A pessoa deu uma autorização', autorizacao_retirada: 'A pessoa retirou uma autorização', impedimento_automatico: 'Impedimento automático: possível citação no relato',
  cadastro_enviado: 'Enviou cadastro', disponibilidade_atualizada: 'Atualizou disponibilidade', vinculos_atualizados: 'Mudou os vínculos declarados', convite_enviado: 'Enviou convite',
  convite_aceito: 'Aceitou convite', convite_recusado: 'Recusou convite', convite_expirado: 'Convite venceu sem resposta', contato_visto: 'Viu o contato da pessoa', atendimento_concluido: 'Concluiu atendimento',
  caso_aberto: 'Abriu o caso', prioridade_confirmada: 'Confirmou prioridade', p0_assumido: 'Assumiu alerta P0', resumo_editado: 'Editou o resumo', vitima_concordou: 'Registrou concordância da vítima',
  vitima_nao_concordou: 'Registrou que a vítima não concordou', impedimento_marcado: 'Marcou impedimento', impedimento_retirado: 'Retirou impedimento', caso_encerrado: 'Encerrou o caso',
  etapa_conferida: 'Conferiu etapa do cadastro', etapa_desfeita: 'Desfez etapa do cadastro', cadastro_ativo: 'Liberou acesso', cadastro_suspenso: 'Suspendeu acesso', cadastro_recusado: 'Não aprovou cadastro' };
const DETALHE = Object.fromEntries([['nome', 'nome'], ['redes', 'redes'], ['grupo', 'grupo'], ['funcao', 'função'], ['onde', 'lugar'], ['quando', 'período'], ...MOTIVOS, ['atendimento', 'Atendimento'], ['apoio', 'Apoio'], ['dossie', 'Dossiê'], ['publico', 'Conteúdo público'], ['juridica', 'Jurídica'], ['psicologica', 'Psicológica'], ['seguranca', 'Segurança'], ['registro', 'Registro profissional'], ['entrevista', 'Entrevista'], ['conflito', 'Conflito de interesse'], ['termo', 'Termo de sigilo']]);

async function telaAcessos() {
  const l = await api.rpc('cs_acessos');
  return ['Registro de acessos', h('p', {}, 'Últimas 300 ações. Este registro não pode ser editado nem apagado pelo portal.'),
    h('div', { classe: 'folha rolar', tabindex: '0', role: 'region', 'aria-label': 'Tabela de acessos' }, l.length ? h('table', {}, h('thead', {}, h('tr', {}, ['Quando', 'Quem', 'O que fez', 'Caso', 'Sobre'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, l.map((a) => h('tr', {}, h('td', {}, data(a.em)), h('td', {}, a.quem), h('td', {}, (ACAO[a.acao] ?? a.acao) + (a.detalhe ? ` (${DETALHE[a.detalhe] ?? a.detalhe})` : '')), h('td', {}, a.caso ?? ''), h('td', {}, a.alvo ?? '')))))
      : h('p', {}, 'Nenhuma ação registrada ainda.'))];
}

async function telaNumeros() {
  const e = await api.rpc('cs_estatisticas');
  if (e.total === null) return ['Estatísticas', h('div', { classe: 'folha' }, h('p', {}, 'Ainda há menos de 10 casos em meses fechados. Os números aparecem quando não for possível identificar ninguém.'))];
  const mes = (m) => new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z'));
  const valor = (n) => (n === null ? 'Oculto' : String(n));
  const tabela = (titulo, obj, nome = (k) => k, ordem = (a, b) => (b[1] ?? -1) - (a[1] ?? -1)) => h('div', { classe: 'folha' }, h('table', {}, h('caption', {}, titulo),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Grupo'), h('th', { scope: 'col', classe: 'num' }, 'Casos'))),
    h('tbody', {}, Object.entries(obj).sort(ordem).map(([k, n]) => h('tr', {}, h('td', {}, nome(k)), h('td', { classe: 'num' }, valor(n)))))));
  const crescente = (a, b) => a[0].localeCompare(b[0]);
  return ['Estatísticas', h('p', {}, 'Só meses já fechados. Grupos com menos de 10 casos ficam ocultos, e às vezes outro grupo também, para ninguém descobrir o número por subtração.'),
    h('div', { classe: 'folha' }, h('dl', { classe: 'totais' }, [['Casos recebidos', valor(e.total)], ['Encaminhados a voluntários', valor(e.encaminhados)], ['Tempo típico até a triagem', e.horas_ate_triagem === null ? 'Oculto' : `${String(e.horas_ate_triagem).replace('.', ',')} h`]]
      .map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
    h('div', { classe: 'grade' }, tabela('Por mês', e.mes, mes, crescente), tabela('Por prioridade', e.prioridade, undefined, crescente), tabela('Por UF', e.uf), tabela('Por tipo (um caso pode ter vários)', e.tipo, (k) => TIPO[k]))];
}

const REVISOES = [['juridica', 'Revisão jurídica', 'advogada'], ['psicologica', 'Revisão psicológica', 'psicóloga'], ['seguranca', 'Revisão de segurança', 'pessoa de segurança']];
const dia = (d) => d.split('-').reverse().join('/');

async function telaSituacao() {
  const s = await api.rpc('cs_situacao');
  const item = (ok, titulo, ...corpo) => h('li', {}, h('h3', {}, titulo), h('p', {}, h('strong', {}, ok ? 'Pronto. ' : 'Falta. '), ...corpo));
  const lugar = h('div', { 'aria-live': 'polite' });
  const ligar = async () => {
    const codigo = await api.rpc('cs_telegram_codigo');
    lugar.replaceChildren(h('p', {}, 'No grupo do Telegram em que o bot está, envie esta mensagem:'), h('p', { classe: 'segredo' }, '/ligar ' + codigo),
      botao('Já enviei', async () => {
        for (let i = 0; i < 10; i++) {
          const nome = await api.rpc('cs_telegram_procurar');
          if (nome) { await recarregar(); return avisar(`Telegram ligado: ${nome}.`); }
          await new Promise((r) => setTimeout(r, 2000));
        }
        avisar('Ainda não achei a mensagem. Confira se o bot está no grupo e envie de novo.');
      }));
  };
  const desfazer = (t, nome) => async () => {
    if (await confirmar('Desfazer a revisão?', `O portal público fecha na hora, até registrar de novo: ${nome.toLowerCase()}.`, 'Desfazer', 'perigo')) await fazer('cs_registrar_revisao', { p_tipo: t, p_por: '' }, 'Revisão desfeita.');
  };
  return ['Situação do portal',
    h('section', { classe: s.aberto ? 'folha' : 'alerta' }, h('h2', {}, s.aberto ? 'O portal público está aberto' : 'O portal público está fechado'),
      h('p', {}, s.aberto ? 'Pessoas podem pedir ajuda e enviar relatos agora.' : 'Quem entra vê os canais oficiais e o aviso de que ainda não recebemos pedidos. Ele abre sozinho quando tudo abaixo estiver pronto.')),
    h('div', { classe: 'folha' }, h('ul', { classe: 'itens' },
      item(s.coordenadores >= 2, 'Duas pessoas na coordenação', `Hoje: ${s.coordenadores}. Se um caso citar uma, a outra cuida.`),
      item(s.rotina_ok, 'Verificação automática', s.rotina_ok ? 'O banco confere alertas a cada minuto.' : 'A verificação de alertas parou. Chame quem cuida do sistema.'),
      h('li', {}, h('h3', {}, 'Alerta de risco imediato no Telegram'), h('p', {}, h('strong', {}, s.alerta_testado_em ? 'Pronto. ' : 'Falta. '),
        !s.token_ok ? 'Guarde o token do bot no cofre do Supabase, com o nome telegram_token. O passo a passo está no guia.'
          : !s.telegram ? 'Ligue o grupo da coordenação ao bot.' : `Os avisos vão para "${s.telegram}", sem nenhum dado do caso.${s.alerta_testado_em ? ' Testado em ' + data(s.alerta_testado_em) + '.' : ' Envie um teste e confirme.'}`),
        lugar, s.token_ok && h('div', { classe: 'linha' },
          s.telegram && botao('Enviar teste', async () => { await api.rpc('cs_testar_alerta'); avisar('Teste enviado. Se chegou no Telegram, confirme.'); }, 'claro'),
          s.telegram && !s.alerta_testado_em && botao('O teste chegou', () => fazer('cs_confirmar_alerta', {}, 'Alerta confirmado.')),
          botao(s.telegram ? 'Trocar o grupo' : 'Ligar o Telegram', ligar, s.telegram ? 'claro' : undefined))),
      REVISOES.map(([t, nome, quem]) => { const x = s.revisoes[t]; return h('li', {}, h('h3', {}, nome),
        h('p', {}, h('strong', {}, x.em ? 'Pronto. ' : 'Falta. '), x.em ? `Feita por ${x.por ?? 'pessoa não informada'}, registrada em ${dia(x.em)}.` : 'Registre só depois que a pessoa aprovar de verdade.'),
        x.em ? botao('Desfazer ' + nome.toLowerCase(), desfazer(t, nome), 'perigo') : h('details', {}, h('summary', {}, 'Registrar ' + nome.toLowerCase()),
          formulario(campo(`Nome e registro da ${quem}`, 'por', { required: true, minlength: 5, maxlength: 160 }), 'Registrar aprovação', async (d) => {
            if (await confirmar('Registrar a aprovação?', `Você declara que ${d.por} revisou e aprovou o portal. Isso fica no registro de acessos com seu nome.`, 'Registrar'))
              await fazer('cs_registrar_revisao', { p_tipo: t, p_por: d.por }, 'Revisão registrada.');
          }))); })))];
}

// ───────────── Sessão parada: avisa e sai ─────────────

const PARADA = 13 * 6e4, FOLGA = 2 * 6e4;
let ultimo = Date.now(), aviso = null;
for (const ev of ['pointerdown', 'keydown', 'scroll']) window.addEventListener(ev, () => { if (!aviso) ultimo = Date.now(); }, { passive: true, capture: true });
setInterval(() => {
  if (!atual) return;
  const parado = Date.now() - ultimo;
  if (parado > PARADA + FOLGA) { aviso?.close(); sair('Você saiu porque o portal ficou 15 minutos parado.'); }
  else if (parado > PARADA && !aviso) {
    aviso = h('dialog', { 'aria-labelledby': 'pt' }, h('h2', { id: 'pt' }, 'Você ainda está aí?'), h('p', {}, 'Por segurança, o portal vai sair em 2 minutos.'),
      h('button', { type: 'button', onclick: () => { ultimo = Date.now(); aviso.close(); } }, 'Continuar conectado'));
    aviso.addEventListener('close', () => { aviso.remove(); aviso = null; });
    document.body.append(aviso);
    aviso.showModal();
  }
}, 5000);

try {
  const { conectar } = await import(config.demo ? '/demo/conexao.js' : './conexao.js');
  api = await conectar(config);
  await seguir();
} catch (e) {
  conteudo.replaceChildren(h('h1', {}, 'O portal não abriu'), h('p', {}, 'Confira a internet e recarregue a página.'));
  if (config.demo) console.error(e);
}
