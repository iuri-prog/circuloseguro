import config from './config.js';
import { resolver } from './prova.js';

// ───────────── Peças: todo texto entra como texto, nunca como HTML ─────────────

function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'classe') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.flat(Infinity).filter((f) => f !== null && f !== undefined && f !== false));
  return el;
}
const p = (...t) => h('p', {}, ...t);
const forte = (t) => h('strong', {}, t);
const bt = (texto, acao, classe) => h('button', { type: 'button', classe, onclick: acao }, texto);
const ligar = (n, t = 'Ligar ' + n) => h('a', { classe: 'ligar', href: 'tel:' + n }, t);

const conteudo = document.getElementById('conteudo');
let chamar, aberto = false;
let r = {};          // respostas: só na memória desta página
let voltarPara = null;

function mostrar(titulo, corpo, { voltar = null, passo } = {}) {
  voltarPara = voltar;
  const h1 = h('h1', { tabindex: '-1' }, titulo);
  conteudo.replaceChildren(...[passo && h('p', { classe: 'passo' }, passo), h1, ...corpo.flat(Infinity)].filter(Boolean));
  h1.focus();
  window.scrollTo(0, 0);
}

// Botão "voltar" do celular: volta um passo em vez de perder o que foi escrito.
function travarHistorico() { if (!history.state?.trava) history.pushState({ trava: true }, ''); }
window.addEventListener('popstate', () => {
  if (!voltarPara) return;
  travarHistorico();
  voltarPara();
});

const inicio = () => { r = {}; mostrar(...telaInicio()); };

const enviar = async (nome, args) => chamar(nome, { ...args, p_prova: await resolver(await chamar('pub_desafio')) });

let n = 0;
function campo(rotulo, nome, { ajuda, linhas, ...attrs } = {}) {
  const id = 'c' + ++n;
  const el = h(linhas ? 'textarea' : 'input', { id, rows: linhas, 'aria-describedby': ajuda && id + 'a', autocomplete: 'off', maxlength: 1000, ...attrs,
    oninput: (e) => { r[nome] = e.target.value; } });
  el.value = r[nome] ?? '';
  return h('div', { classe: 'campo' }, h('label', { for: id }, rotulo), ajuda && h('small', { id: id + 'a' }, ajuda), el);
}
function escolha(pergunta, nome, opcoes, aoMudar) {
  const g = 'g' + ++n;
  return h('fieldset', {}, h('legend', {}, pergunta), opcoes.map(([v, t]) =>
    h('label', { classe: 'opcao' }, h('input', { type: 'radio', name: g, checked: r[nome] === v, onchange: () => { r[nome] = v; aoMudar?.(v); } }), h('span', {}, t))));
}
function marcas(pergunta, nome, opcoes) {
  r[nome] ??= [];
  return h('fieldset', {}, h('legend', {}, pergunta), opcoes.map(([v, t, orientacao]) => {
    const lugar = h('div', { 'aria-live': 'polite' });
    const ver = () => lugar.replaceChildren(...(orientacao && r[nome].includes(v) ? [h('div', { classe: 'orienta' }, h('p', {}, orientacao()))] : []));
    ver();
    return [h('label', { classe: 'opcao' }, h('input', { type: 'checkbox', checked: r[nome].includes(v), onchange: (e) => {
      r[nome] = e.target.checked ? [...r[nome], v] : r[nome].filter((x) => x !== v);
      ver();
    } }), h('span', {}, t)), lugar];
  }));
}
const autorizacao = (nome, texto, aviso) => h('div', { classe: 'autoriza' },
  h('label', { classe: 'opcao' }, h('input', { type: 'checkbox', checked: r[nome] === true, onchange: (e) => { r[nome] = e.target.checked; } }), h('span', {}, texto)),
  aviso && h('p', {}, forte('Não dá para desfazer: '), aviso));

// Mostra o erro ao lado do botão e não deixa enviar duas vezes.
function envio(texto, acao) {
  const erro = h('p', { classe: 'erro', role: 'alert' });
  const b = bt(texto, async () => {
    if (b.getAttribute('aria-disabled')) return;
    b.setAttribute('aria-disabled', 'true');
    erro.textContent = '';
    try { await acao(); } catch (e) { erro.textContent = e.message; } finally { b.removeAttribute('aria-disabled'); }
  });
  return { erro, b };
}
class Falta extends Error {}
const exigir = (ok, msg) => { if (!ok) throw new Falta(msg); };

// ───────────── Início ─────────────

function telaInicio() {
  const botao = (t, d, acao) => h('li', {}, h('button', { type: 'button', onclick: acao }, h('strong', {}, t), d));
  return ['Círculo Seguro', [
    p('Acolhemos pessoas que sofreram abuso no meio mágico ou ocultista e as conectamos a psicólogos e advogados voluntários.'),
    h('p', { classe: 'nota' }, forte('Não somos um serviço de emergência.'), ' Se você está em perigo agora, ligue 190.'),
    !aberto && h('p', { classe: 'erro' }, 'Ainda não estamos recebendo pedidos nem relatos. Procure os canais oficiais no topo desta página.'),
    h('ul', { classe: 'caminhos' },
      botao('Preciso de ajuda', 'Falar com alguém. Não é preciso contar o que houve.', () => (aberto ? ajuda1() : fechado())),
      botao('Quero fazer um relato', 'Contar o que aconteceu, com ou sem seu nome.', () => (aberto ? antesDoRelato() : fechado())),
      botao('Quero ser voluntário', 'Para profissionais de psicologia, direito e apoio.', voluntario)),
    p('Sua fé e suas práticas não estão em julgamento. Olhamos para o que fizeram com você, não para aquilo em que você acredita.'),
    h('p', { classe: 'suave' }, '"Sair rápido" fecha esta página, mas não apaga o histórico do navegador. Se alguém mexe no seu celular, use uma janela anônima ou o aparelho de alguém de confiança. Apertar Esc três vezes também sai.'),
  ]];
}
function fechado() {
  mostrar('Ainda não abrimos', [
    p('O Círculo Seguro está em preparação e ainda não recebe pedidos nem relatos.'),
    p('Enquanto isso, estes serviços são gratuitos:'),
    h('ul', {}, h('li', {}, forte('190'), ': perigo agora.'), h('li', {}, forte('180'), ': violência contra mulheres, a qualquer hora.'),
      h('li', {}, forte('100'), ': violação de direitos humanos, a qualquer hora.'), h('li', {}, forte('188'), ' (CVV): apoio emocional, a qualquer hora.'),
      h('li', {}, forte('Hospital do SUS'), ': violência sexual, o quanto antes, sem precisar de B.O.')),
    bt('Voltar ao início', inicio, 'claro')], { voltar: inicio });
}

// ───────────── Preciso de ajuda ─────────────

const PASSO_AJUDA = (i) => `Pergunta ${i}`;
function ajuda1() {
  travarHistorico();
  const { erro, b } = envio('Continuar', () => {
    exigir(r.perigo, 'Escolha uma opção. Se não tiver certeza, marque "Não sei".');
    r.perigo === 'nao' ? ajuda2() : perigoAgora();
  });
  mostrar('Preciso de ajuda', [
    h('p', { classe: 'nota' }, 'Você não precisa contar o que aconteceu nem fazer um relato para receber apoio.'),
    escolha('Você está em perigo agora?', 'perigo', [['sim', 'Sim'], ['nao', 'Não'], ['nao_sei', 'Não sei']]),
    erro, h('div', { classe: 'acoes' }, b, bt('Voltar', inicio, 'link'))], { voltar: inicio, passo: 'Pergunta 1 de 6' });
}
function perigoAgora() {
  mostrar('Ligue 190 agora', [
    h('div', { classe: 'alerta' }, p('Se não puder falar, peça a alguém para ligar por você.'), p('Se der, vá para um lugar com outras pessoas.'), ligar('190')),
    p('Nossa equipe não consegue chegar até você. Se quiser, deixe um contato: seu pedido fica no topo da fila da coordenação.'),
    p('O atendimento depende da disponibilidade da equipe, e a resposta pode demorar. Não espere por nós para ligar 190.'),
    h('div', { classe: 'acoes' }, bt('Deixar meu contato', ajuda2, 'claro'), bt('Voltar', ajuda1, 'link'))], { voltar: ajuda1 });
}
function ajuda2() {
  const { erro, b } = envio('Continuar', () => {
    exigir(r.menor !== undefined, 'Escolha uma opção.');
    r.menor ? menor(ajuda2) : ajuda3();
  });
  const antes = r.perigo === 'nao' ? ajuda1 : perigoAgora;
  mostrar('Sua idade', [escolha('Você tem menos de 18 anos?', 'menor', [[true, 'Sim'], [false, 'Não']]),
    erro, h('div', { classe: 'acoes' }, b, bt('Voltar', antes, 'link'))], { voltar: antes, passo: 'Pergunta 2 de 6' });
}
const contato = () => [
  campo('Como podemos chamar você?', 'apelido', { ajuda: 'Pode ser um nome inventado.', maxlength: 120 }),
  campo('Qual contato é seguro para você?', 'contato', { ajuda: 'Telefone ou e-mail. Escolha um que só você veja.', maxlength: 160 }),
  escolha('Como prefere que a gente fale?', 'forma', [['Mensagem', 'Mensagem'], ['Ligação', 'Ligação'], ['E-mail', 'E-mail']]),
  campo('Qual é o melhor horário?', 'horario', { ajuda: 'Não vamos dizer o assunto a mais ninguém.', maxlength: 200 }),
];
const APOIO = 'Autorizo o Círculo Seguro a guardar estes dados e me contatar para oferecer apoio. Posso mudar de ideia quando quiser.';
const temContato = () => exigir((r.contato ?? '').trim().length >= 5, 'Informe um contato seguro, como telefone ou e-mail.');
async function enviarAjuda() {
  temContato();
  exigir(r.autoriza, 'Para guardar seu contato e falar com você, precisamos que marque a autorização.');
  const codigo = await enviar('pub_pedir_ajuda', { p_perigo: r.perigo ?? 'nao', p_menor: r.menor, p_ajuda: r.ajuda ?? 'nao_sei', p_apelido: r.apelido ?? '',
    p_contato: r.contato, p_forma: r.forma ?? '', p_horario: r.horario ?? '', p_autoriza: true });
  recebido(codigo);
}
function ajuda3() {
  const { erro, b } = envio('Pedir ajuda', enviarAjuda);
  mostrar('Como falar com você', [
    escolha('Que ajuda você procura?', 'ajuda', [['psicologia', 'Psicológica'], ['juridico', 'Jurídica'], ['ambas', 'As duas'], ['nao_sei', 'Não sei']]),
    contato(), autorizacao('autoriza', APOIO), erro, h('div', { classe: 'acoes' }, b, bt('Voltar', ajuda2, 'link'))], { voltar: ajuda2, passo: 'Perguntas 3 a 6 de 6' });
}
const mostrarCodigo = (codigo) => [h('p', { classe: 'codigo' }, codigo),
  p(forte('Anote em um lugar seguro.'), ' Ele aparece só agora, e não conseguimos recuperá-lo.')];
function recebido(codigo) {
  const nome = (r.apelido ?? '').trim(), perigo = r.perigo !== 'nao';
  r = {};
  mostrar('Recebemos seu pedido', [
    perigo && h('div', { classe: 'alerta' }, p('Se ainda houver perigo, não espere nosso contato.'), ligar('190')),
    p(`${nome ? nome + ', uma' : 'Uma'} pessoa da nossa equipe vai ler e falar com você pelo contato que deixou.`),
    p('O atendimento depende da disponibilidade da equipe, e a resposta pode demorar. Se piorar ou houver perigo, ligue 190.'),
    h('h2', {}, 'Seu código'), mostrarCodigo(codigo), p('Com ele, você lê mensagens nossas ou cancela o pedido.'),
    bt('Voltar ao início', inicio, 'claro')], { voltar: inicio });
}

// ───────────── Menor de 18: o relato não abre ─────────────

function menor(voltar) {
  mostrar('Que bom que você procurou ajuda', [
    p('Para quem tem menos de 18 anos, existem serviços próprios e gratuitos, que podem agir para proteger você.'),
    h('ul', {}, h('li', {}, forte('Disque 100'), ': grátis, todos os dias, a qualquer hora. Não precisa dizer seu nome.'),
      h('li', {}, forte('Conselho Tutelar'), ' da sua cidade: a prefeitura informa o endereço e o telefone.'), h('li', {}, forte('190'), ', se você estiver em perigo agora.')),
    h('div', { classe: 'alerta' }, ligar('100'), ligar('190')),
    p('Se houver um adulto em quem você confia, conte a ele.'),
    p('Se quiser, deixe um apelido e um contato seguro. Uma pessoa da coordenação vai falar com você. Não conte aqui o que aconteceu.'),
    p('Para proteger você, talvez a gente precise avisar os serviços de proteção.'),
    h('div', { classe: 'acoes' }, bt('Deixar meu contato', () => menorContato(voltar), 'claro'), bt('Voltar', voltar, 'link'))], { voltar });
}
function menorContato(voltar) {
  const volta = () => menor(voltar);
  const { erro, b } = envio('Enviar contato', enviarAjuda);
  mostrar('Seu contato', [contato(), autorizacao('autoriza', APOIO), erro, h('div', { classe: 'acoes' }, b, bt('Voltar', volta, 'link'))], { voltar: volta });
}

// ───────────── Relato ─────────────

function antesDoRelato() {
  travarHistorico();
  mostrar('Antes de começar', [
    p(forte('Você decide o que contar.'), ' Pode pular perguntas e desistir a qualquer momento. Nada é enviado antes do botão final.'),
    p(forte('Quem lê: '), 'a triagem e a coordenação. O advogado ou psicólogo voluntário só recebe um resumo curto, sem seu nome, até aceitar o caso e você concordar.'),
    p(forte('Para que serve: '), 'entender como ajudar você. Se você autorizar, também para montar um dossiê para as autoridades.'),
    p(forte('O que este relato não é: '), 'ele não substitui a denúncia à polícia ou ao Ministério Público e não interrompe prazos.'),
    p(forte('Limites do sigilo: '), 'cuidamos do seu relato com restrição de acesso e registro de quem lê. Mas nenhum sigilo é absoluto: uma ordem da Justiça ou um risco grave à vida pode nos obrigar a compartilhar informações.'),
    p(forte('Processo sem a sua vontade: '), 'se certos crimes chegarem às autoridades, elas podem investigar mesmo que você não queira. É o caso, em regra, dos crimes sexuais e dos golpes ocorridos a partir de maio de 2026.'),
    h('p', { classe: 'suave' }, 'Leva de 5 a 15 minutos. As respostas não ficam salvas se você sair no meio.'),
    h('div', { classe: 'acoes' }, bt('Começar', () => passo(0)), bt('Só quero ajuda, sem relatar', ajuda1, 'claro'), bt('Agora não', inicio, 'link'))], { voltar: inicio });
}

const CVV = 'Você não precisa passar por isso só. Ligue 188 (CVV), grátis, a qualquer hora. Se o risco é agora, ligue 192 ou vá a um pronto-socorro.';
const SINAIS = [
  ['ameaca_em_curso', 'Estou sob ameaça, agressão ou sem poder sair', () => 'Ligue 190 agora.'],
  ['risco_a_vida', 'Penso em tirar minha vida', () => CVV],
  ['violencia_sexual_recente', 'Sofri violência sexual há poucos dias', () => 'Procure um hospital do SUS o quanto antes, sem precisar de B.O. Alguns remédios, como o que previne o HIV, precisam começar em até 72 horas. Depois disso, o atendimento continua sendo seu direito. Vale para mulheres, homens e qualquer pessoa.'],
  ['contato_continuo', 'A pessoa continua me procurando ou perseguindo', () => 'Guarde as mensagens e não apague a conversa. Você pode registrar B.O.'],
  ['chantagem', 'Estão me chantageando', () => 'Guarde as mensagens e não apague a conversa. Você pode registrar B.O.'],
  ['perda_em_andamento', 'Ainda estou perdendo dinheiro', () => 'Fale agora com seu banco. Se foi Pix, peça a devolução pelo MED, no aplicativo do banco. O prazo é de 80 dias, mas quanto antes, maior a chance. A devolução não é garantida.'],
  ['sofrimento_intenso', 'Está muito difícil aguentar', () => 'O CVV atende pelo 188, grátis, a qualquer hora.'],
  ['prazo_juridico', 'Há um prazo na Justiça chegando', () => 'Se tiver a data, diga nos próximos passos. A Defensoria Pública também pode ajudar.'],
];
const TIPOS = [
  ['sexual', 'Assédio ou violência sexual'],
  ['golpe', 'Golpe ou prejuízo financeiro: cobrança abusiva, promessa de cura ou resultado, pagamento para "retirar" maldição'],
  ['pressao', 'Pressão psicológica: humilhação, controle, afastamento da família e dos amigos'],
  ['manipulacao', 'Manipulação espiritual: medo de castigo, maldição ou entidade para conseguir obediência, dinheiro, sexo ou silêncio'],
  ['ameaca', 'Ameaça, perseguição ou chantagem, inclusive com segredos, fotos ou juramentos'],
  ['agressao', 'Agressão física, privação de sono ou comida, ou uso forçado de substâncias'],
  ['trabalho', 'Trabalho sem pagamento ou exploração'], ['exposicao', 'Exposição de dados ou imagens íntimas'],
  ['discriminacao', 'Discriminação ou intolerância religiosa'], ['outro', 'Outro'], ['nao_sei', 'Não sei definir'],
];
const QUEM = [['vitima', 'A pessoa que viveu isso'], ['testemunha', 'Testemunha'], ['terceiro', 'Alguém contando por outra pessoa']];

const PASSOS = [
  { titulo: 'Você', campos() {
    const extra = h('div', {});
    const ver = () => extra.replaceChildren(...(r.anonimo === true ? [h('p', { classe: 'nota' }, 'Não pedimos nome nem contato. Você recebe um código para acompanhar. Evite escrever detalhes que só você saberia.')]
      : r.anonimo === false ? contato() : []));
    ver();
    return [escolha('Você tem menos de 18 anos?', 'menor', [[true, 'Sim'], [false, 'Não']]), escolha('Você é:', 'quem', QUEM),
      escolha('Você quer:', 'anonimo', [[false, 'Me identificar'], [true, 'Ficar anônimo']], ver), extra];
  }, conferir() {
    exigir(r.menor !== undefined, 'Diga se você tem menos de 18 anos.');
    if (r.menor) { menor(() => passo(0)); return 'parar'; }
    exigir(r.quem, 'Diga se você viveu, viu ou está contando por outra pessoa.');
    exigir(r.anonimo !== undefined, 'Escolha se quer se identificar ou ficar anônimo.');
    if (!r.anonimo) temContato();
  }, obrigatorio: true },
  { titulo: 'Agora', campos: () => [marcas('Alguma destas coisas está acontecendo? Marque quantas quiser, ou pule.', 'sinais', SINAIS)] },
  { titulo: 'O que aconteceu?', campos: () => [p('Isso só organiza o atendimento: não é uma conclusão sobre crime. Você recebe apoio mesmo que não seja crime.'), marcas('Marque quantas quiser', 'categorias', TIPOS)] },
  { titulo: 'Com suas palavras', campos: () => [
    campo('Conte o que aconteceu, com suas palavras, até onde se sentir confortável.', 'texto', { linhas: 10, maxlength: 20000, ajuda: 'Não precisa estar em ordem nem completo. Você pode acrescentar algo depois, com seu código. Não escreva senhas.' })] },
  { titulo: 'Sobre o dinheiro', se: () => r.categorias?.includes('golpe'), campos: () => [
    p('Tudo aqui é opcional. Não escreva senha, número de cartão nem dados completos da conta.'),
    campo('Valor aproximado', 'valor'), campo('Datas dos pagamentos', 'datas'), campo('Como pagou', 'pagamento', { ajuda: 'Pix, cartão, dinheiro, bens ou outra forma.' }),
    campo('O que foi prometido', 'prometido', { linhas: 3 }), campo('Guardou comprovantes? Quais?', 'comprovantes'),
    h('p', { classe: 'nota' }, 'Guarde os comprovantes e registre um B.O. Em alguns casos há prazo para agir, muitas vezes de seis meses. Uma advogada pode explicar qual vale para você.')] },
  { titulo: 'Se você lembrar', campos: () => [p('Tudo aqui é opcional. Só diga o que tem: não precisa enviar nada agora.'),
    campo('Quando foi', 'quando'), campo('Onde foi', 'onde'), campo('Alguém pode ter visto ou sabe?', 'testemunhas'), campo('Já existe B.O.?', 'bo'),
    campo('O que você guardou?', 'provas', { ajuda: 'Mensagens, áudios, comprovantes ou outras coisas.' }), h('details', {}, h('summary', {}, 'Como guardar provas'), provas())] },
  { titulo: 'Sobre a pessoa ou o grupo', campos: () => [
    p('Tudo aqui é opcional. Escreva só o que você já sabe. Não procure, não siga e não confronte a pessoa: isso pode colocar você em risco e atrapalhar uma investigação.'),
    campo('Nome ou apelido', 'ap_nome', { maxlength: 200 }), campo('@ ou link de rede social', 'ap_redes'), campo('Grupo ou ordem', 'ap_grupo', { maxlength: 200 }), campo('Função no grupo', 'ap_funcao', { maxlength: 200 }),
    h('p', { classe: 'nota' }, 'Se a pessoa faz parte da equipe do Círculo Seguro, escreva o nome dela aqui. Ela não poderá ver este relato.'),
    h('p', { classe: 'suave' }, 'Aqui, ela é chamada de "pessoa apontada". Quem decide sobre culpa é a Justiça.')] },
  { titulo: 'O que você autoriza', campos: () => [p('Cada escolha é separada. Dizer não a uma não muda as outras nem o seu atendimento.'),
    autorizacao('apoio', 'Apoio: autorizo usar meu relato para me oferecer apoio psicológico ou jurídico.'),
    r.quem === 'vitima' ? [
      autorizacao('dossie', 'Dossiê para autoridades: autorizo incluir meu relato em um dossiê para a polícia ou o Ministério Público. Uma advogada revisa antes.',
        'depois de entregue às autoridades, não conseguimos recolher o relato, e o processo pode seguir mesmo que você mude de ideia.'),
      autorizacao('publico', 'Conteúdo público: autorizo usar informações gerais do meu relato em conteúdos educativos, sem nome nem detalhes que me identifiquem.',
        'o que já foi publicado pode ter sido copiado por outras pessoas. Antes de publicar, mostramos o texto a você.')]
      : h('p', { classe: 'nota' }, 'Autorizar o dossiê ou conteúdo público cabe só à pessoa que viveu a situação.')] },
];
function vizinho(i, d) { do i += d; while (PASSOS[i]?.se && !PASSOS[i].se()); return i; }

function passo(i) {
  if (i < 0) return antesDoRelato();
  if (i >= PASSOS.length) return revisar();
  const s = PASSOS[i], voltar = () => passo(vizinho(i, -1)), seguir = () => passo(vizinho(i, 1));
  const { erro, b } = envio('Continuar', () => { if (s.conferir?.() !== 'parar') seguir(); });
  const visiveis = PASSOS.filter((x) => !x.se || x.se());
  mostrar(s.titulo, [s.campos(), erro, h('div', { classe: 'acoes' }, b, !s.obrigatorio && bt('Pular', seguir, 'claro'), bt('Voltar', voltar, 'link'), bt('Desistir', desistir, 'link'))],
    { voltar, passo: `Passo ${visiveis.indexOf(s) + 1} de ${visiveis.length}` });
}

function desistir() {
  const volta = voltarPara, tela = [...conteudo.childNodes];
  const continuar = () => { voltarPara = volta; conteudo.replaceChildren(...tela); conteudo.querySelector('h1').focus(); };
  mostrar('Quer mesmo desistir?', [p('O que você escreveu será apagado desta página. Nada foi enviado.'), p('Você pode voltar quando quiser, e pode pedir ajuda sem fazer relato.'),
    h('div', { classe: 'acoes' }, bt('Continuar o relato', continuar), bt('Desistir e apagar', inicio, 'claro'))], { voltar: continuar });
}

function revisar() {
  const nomes = (l, m) => (l ?? []).map((v) => m.find(([k]) => k === v)[1]).join('\n');
  const golpe = PASSOS[4].se();
  const linhas = [['Você é', nomes([r.quem], QUEM)], ['Identificação', r.anonimo ? 'Anônimo' : [r.apelido, r.contato, r.forma, r.horario].filter(Boolean).join('\n')],
    ['Acontecendo agora', nomes(r.sinais, SINAIS)], ['O que aconteceu', nomes(r.categorias, TIPOS)], ['Seu relato', r.texto],
    ...(golpe ? [['Valor', r.valor], ['Datas', r.datas], ['Pagamento', r.pagamento], ['O que foi prometido', r.prometido], ['Comprovantes', r.comprovantes]] : []),
    ['Quando', r.quando], ['Onde', r.onde], ['Quem viu ou sabe', r.testemunhas], ['B.O.', r.bo], ['O que guardou', r.provas],
    ['Pessoa apontada', [r.ap_nome, r.ap_redes, r.ap_grupo, r.ap_funcao].filter(Boolean).join('\n')],
    ['Autorizações', [r.apoio ? 'Apoio: sim' : 'Apoio: não', ...(r.quem === 'vitima' ? [r.dossie ? 'Dossiê: sim' : 'Dossiê: não', r.publico ? 'Conteúdo público: sim' : 'Conteúdo público: não'] : [])].join('\n')]];
  const { erro, b } = envio('Enviar relato', async () => {
    const textos = ['apelido', 'contato', 'forma', 'horario', 'texto', 'quando', 'onde', 'testemunhas', 'bo', 'provas', 'ap_nome', 'ap_redes', 'ap_grupo', 'ap_funcao',
      ...(golpe ? ['valor', 'datas', 'pagamento', 'prometido', 'comprovantes'] : [])];
    const env = { menor: r.menor, quem: r.quem, anonimo: r.anonimo, sinais: r.sinais ?? [], categorias: r.categorias ?? [], apoio: !!r.apoio, dossie: !!r.dossie, publico: !!r.publico };
    for (const k of textos) if (r[k]) env[k] = r[k];
    // Se escolheu anônimo depois de preencher o contato, ele nem sai do aparelho.
    if (r.anonimo) for (const k of ['apelido', 'contato', 'forma', 'horario']) delete env[k];
    enviado(await enviar('pub_enviar_relato', { p: env }));
  });
  const voltar = () => passo(PASSOS.length - 1);
  mostrar('Revisar e enviar', [p('Confira o que escreveu. Depois de enviado, o texto original não muda, mas você pode acrescentar ou corrigir com seu código.'),
    !r.apoio && h('p', { classe: 'nota' }, 'Você não autorizou o apoio. Vamos guardar o relato, mas não vamos chamar você para atendimento.'),
    h('dl', {}, linhas.filter(([, v]) => v?.trim()).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
    erro, h('div', { classe: 'acoes' }, b, bt('Voltar e mudar', voltar, 'claro'), bt('Desistir e apagar', desistir, 'link'))], { voltar });
}
function enviado(codigo) {
  const urgente = (r.sinais ?? []).some((s) => ['ameaca_em_curso', 'risco_a_vida'].includes(s)), vida = r.sinais?.includes('risco_a_vida'), anonimo = r.anonimo;
  r = {};
  mostrar('Obrigado por confiar em nós', [
    p('O que aconteceu não foi culpa sua.'),
    urgente && h('div', { classe: 'alerta' }, p('Se houver perigo agora, não espere nosso contato.'), ligar('190'), vida && [ligar('188', 'Ligar 188 (CVV)'), ligar('192', 'Ligar 192 (SAMU)')]),
    h('h2', {}, 'Seu código'), mostrarCodigo(codigo), p('Com ele, você lê nossas mensagens, acrescenta informações e muda suas autorizações.'),
    h('h2', {}, 'E agora'), p(`A equipe lê conforme a disponibilidade, e a resposta pode demorar. ${anonimo ? 'Como você ficou anônimo, a resposta aparece aqui no portal, com o código.' : 'Falamos com você pelo contato que deixou.'}`),
    h('h2', {}, 'Se quiser denunciar'), p('Procure uma delegacia, a delegacia online do seu estado ou o Ministério Público.'),
    bt('Voltar ao início', inicio, 'claro')], { voltar: inicio });
}

// ───────────── Já tenho um código ─────────────

const dh = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
function pedirCodigo() {
  travarHistorico();
  r = {};
  const { erro, b } = envio('Abrir', async () => { const c = r.codigo ?? ''; await acompanhar(c); });
  mostrar('Já tenho um código', [campo('Seu código', 'codigo', { maxlength: 40, autocapitalize: 'characters', spellcheck: 'false', ajuda: 'São 16 letras e números. Tanto faz usar traços ou não.' }), erro,
    h('div', { classe: 'acoes' }, b, bt('Voltar', inicio, 'link')),
    h('p', { classe: 'suave' }, 'Se perdeu o código, faça um novo pedido de ajuda: não conseguimos recuperá-lo.')], { voltar: inicio });
}
async function acompanhar(codigo, aviso) {
  const c = await chamar('pub_acompanhar', { p_codigo: codigo });
  const NOMES = { apoio: 'Apoio', dossie: 'Dossiê para autoridades', publico: 'Conteúdo público' };
  const TIPO = { mensagem: 'Você enviou uma mensagem', adendo: 'Você acrescentou algo ao relato', pedido_dados: 'Você fez um pedido sobre seus dados' };
  r = { tipo: 'mensagem' };
  const e = envio('Enviar', async () => {
    exigir((r.novo ?? '').trim(), 'Escreva algo antes de enviar.');
    await chamar('pub_escrever', { p_codigo: codigo, p_tipo: r.tipo, p_texto: r.novo });
    await acompanhar(codigo, 'Recebemos o que você enviou.');
  });
  const aut = (t) => {
    const { erro, b } = envio(c[t] ? 'Retirar' : 'Autorizar', async () => {
      await chamar('pub_autorizar', { p_codigo: codigo, p_tipo: t, p_concede: !c[t] });
      await acompanhar(codigo, c[t] ? 'Pronto. Paramos de usar para isso a partir de agora. O que já foi entregue às autoridades ou publicado não pode ser recolhido.' : 'Pronto. Autorização registrada.');
    });
    b.className = 'claro';
    b.setAttribute('aria-label', `${c[t] ? 'Retirar' : 'Autorizar'}: ${NOMES[t]}`);
    return h('div', { classe: 'autoriza' }, p(forte(NOMES[t]), c[t] ? ': você autorizou.' : ': você não autorizou.'),
      !c[t] && t === 'dossie' && p('Depois de entregue às autoridades, não conseguimos recolher o relato.'),
      !c[t] && t === 'publico' && p('O que for publicado pode ser copiado por outras pessoas.'), b, erro);
  };
  mostrar(c.origem === 'relato' ? 'Seu relato' : 'Seu pedido', [
    aviso && h('p', { classe: 'nota', role: 'status' }, aviso),
    p(`Recebemos em ${dh.format(new Date(c.recebido_em))}.${c.encerrado ? ' O atendimento foi encerrado, mas você ainda pode escrever.' : ''}`),
    c.origem === 'relato' && h('p', { classe: 'suave' }, 'Por segurança, o texto do relato não aparece aqui.'),
    h('h2', {}, 'Mensagens'),
    c.mensagens.length ? h('ul', { classe: 'mensagens' }, c.mensagens.map((m) => h('li', { classe: m.autor === 'pessoa' && 'sua' }, forte(m.autor === 'equipe' ? 'Equipe' : TIPO[m.tipo]), `, ${dh.format(new Date(m.em))}`, m.texto && [h('br'), m.texto])))
      : p('Ainda não há mensagens da equipe.'),
    escolha('O que você quer fazer?', 'tipo', [['mensagem', 'Enviar uma mensagem'], c.origem === 'relato' && ['adendo', 'Acrescentar ou corrigir algo no relato'], ['pedido_dados', 'Pedir cópia, correção ou exclusão dos meus dados']].filter(Boolean)),
    campo('Escreva aqui', 'novo', { linhas: 4, maxlength: 5000 }), e.erro, h('div', { classe: 'acoes' }, e.b),
    h('h2', {}, 'Suas autorizações'), aut('apoio'), c.pode_dossie && [aut('dossie'), aut('publico')],
    bt('Fechar', inicio, 'claro')], { voltar: inicio });
}

// ───────────── Páginas de informação ─────────────

const provas = () => h('ul', {}, ['Não apague conversas, áudios, fotos nem e-mails, mesmo que doa olhar. Se preferir, peça a alguém de confiança para guardar.',
  'Guarde o arquivo original. Um print ajuda, mas não substitui a conversa no aparelho.', 'Nos prints, mostre a data, o nome do perfil e o endereço da página.',
  'Guarde comprovantes de pagamento, contratos e anúncios.', 'Anote datas, lugares e quem estava lá, enquanto lembra.',
  'Imagens íntimas: não envie a nós nem a ninguém. A advogada vai orientar como preservar e entregar.',
  'Não invada contas, não grave escondido sem orientação e não confronte a pessoa.'].map((t) => h('li', {}, t)));
const fechar = () => bt('Voltar ao início', inicio, 'claro');

function voluntario() {
  travarHistorico();
  mostrar('Quero ser voluntário', [p('Procuramos profissionais de psicologia e direito, e pessoas para triagem e divulgação.'),
    h('ol', {}, ['Você cria uma conta e preenche o cadastro.', 'Conferimos seu CRP ou OAB, fazemos uma entrevista e checamos conflito de interesse.', 'Você assina um termo de sigilo.',
      'Só então pode receber convites. Antes disso, não vê nenhum caso.'].map((t) => h('li', {}, t))),
    p(forte('Não é permitido'), ' oferecer ou vender serviços espirituais, nem cobrar de quem for atendido.'),
    h('div', { classe: 'acoes' }, bt('Criar minha conta', () => { location.href = config.equipe; }), fechar())], { voltar: inicio });
}
function privacidade() {
  travarHistorico();
  mostrar('Privacidade', [h('ul', {}, ['Pedimos o mínimo, e quase tudo é opcional.', 'Seu nome fica separado do seu caso. Quem consulta seu contato fica registrado.',
    'Não vendemos dados, não usamos anúncios e não colocamos relatos em ferramentas de inteligência artificial.', 'Os dados ficam em um serviço contratado nos Estados Unidos.',
    'Você pode pedir cópia, correção ou exclusão com seu código.',
    config.prazoGuarda ? `Guardamos os dados por ${config.prazoGuarda}.` : 'O prazo de guarda dos dados será informado aqui antes de começarmos a receber pedidos.',
    config.responsavel && config.email ? `Responsável pelos dados: ${config.responsavel}. Contato: ${config.email}.` : 'O responsável pelos dados e o contato dele serão informados aqui antes de começarmos a receber pedidos.',
    'Se houver um vazamento que possa prejudicar você, avisaremos pelo contato que deixou ou, se for anônimo, por mensagem aqui no portal.'].map((t) => h('li', {}, t))), fechar()], { voltar: inicio });
}
function guardar() { travarHistorico(); mostrar('Como guardar provas', [provas(), fechar()], { voltar: inicio }); }

function rodape() {
  // Sai de um relato em andamento só depois de confirmar.
  const ir = (f) => () => { if (Object.values(r).some((v) => (Array.isArray(v) ? v.length : v)) && r.quem) desistir(); else { r = {}; f(); } };
  document.getElementById('rodape').replaceChildren(h('ul', {}, [['Já tenho um código', pedirCodigo], ['Como guardar provas', guardar], ['Privacidade', privacidade]]
    .map(([t, f]) => h('li', {}, bt(t, ir(f), 'link')))), h('p', { classe: 'suave' }, 'Não somos serviço de emergência, polícia nem órgão do governo. O atendimento depende da disponibilidade da equipe.'));
}

try {
  if (config.demo) {
    const f = document.getElementById('faixa');
    f.textContent = 'Demonstração. Não escreva nada real: nada é enviado nem fica salvo.';
    f.hidden = false;
  }
  const { conectar } = await import(config.demo ? '/demo/conexao-publico.js' : './conexao.js');
  chamar = await conectar(config);
  try { aberto = await chamar('pub_aberto'); } catch { aberto = false; }
  rodape();
  inicio();
} catch (e) {
  conteudo.replaceChildren(h('h1', {}, 'O portal não abriu'), p('Recarregue a página. Se precisar de ajuda agora, use os canais no topo.'));
  if (config.demo) console.error(e);
}
