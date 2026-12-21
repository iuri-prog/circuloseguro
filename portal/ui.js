// Peças de tela. Todo texto entra como texto, nunca como HTML.
export function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'classe') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.flat(Infinity).filter((f) => f !== null && f !== undefined && f !== false));
  return el;
}

let relogio;
export function avisar(texto) {
  const a = document.getElementById('aviso');
  a.textContent = texto;
  clearTimeout(relogio);
  relogio = setTimeout(() => { a.textContent = ''; }, 8000);
}

// Botão que não dispara duas vezes e mostra o erro no aviso.
export const botao = (texto, acao, classe) => h('button', { type: 'button', classe, onclick: async (ev) => {
  const b = ev.currentTarget;
  // aria-disabled em vez de disabled: o foco do teclado não se perde.
  if (b.getAttribute('aria-disabled')) return;
  b.setAttribute('aria-disabled', 'true');
  try { await acao(); } catch (e) { avisar(e.message); } finally { b.removeAttribute('aria-disabled'); }
} }, texto);

let n = 0;
export function campo(rotulo, nome, { ajuda, tipo = 'text', opcoes, linhas, valor, ...resto } = {}) {
  const id = 'c' + ++n;
  const attrs = { id, name: nome, 'aria-describedby': ajuda && id + 'a', ...resto };
  const el = opcoes ? h('select', attrs, opcoes.map(([v, t]) => h('option', { value: v, selected: v === valor }, t)))
    : linhas ? h('textarea', { ...attrs, rows: linhas }) : h('input', { ...attrs, type: tipo });
  if (opcoes) for (const o of el.options) o.value = opcoes[o.index][0];
  if (valor !== undefined && !opcoes) el.value = valor;
  return h('div', { classe: 'campo' }, h('label', { for: id }, rotulo), ajuda && h('small', { id: id + 'a' }, ajuda), el);
}
export const marcar = (texto, props = {}) => h('label', { classe: 'marcar' }, h('input', { type: 'checkbox', ...props }), h('span', {}, texto));

export function formulario(campos, textoBotao, enviar, ...depois) {
  const erro = h('p', { classe: 'erro', role: 'alert' });
  const enviarBt = h('button', {}, textoBotao);
  return h('form', { onsubmit: async (ev) => {
    ev.preventDefault();
    const f = ev.currentTarget;
    erro.textContent = '';
    if (enviarBt.getAttribute('aria-disabled')) return;
    enviarBt.setAttribute('aria-disabled', 'true');
    try { await enviar(Object.fromEntries(new FormData(f)), f); } catch (e) { erro.textContent = e.message; } finally { enviarBt.removeAttribute('aria-disabled'); }
  } }, campos, erro, enviarBt, depois);
}

export function confirmar(titulo, texto, sim, classe) {
  return new Promise((ok) => {
    const d = h('dialog', { 'aria-labelledby': 'dt' }, h('h2', { id: 'dt' }, titulo), h('p', {}, texto),
      h('div', { classe: 'linha' },
        h('button', { type: 'button', classe, onclick: () => d.close('sim') }, sim),
        h('button', { type: 'button', classe: 'claro', autofocus: true, onclick: () => d.close() }, 'Voltar')));
    d.addEventListener('close', () => { d.remove(); ok(d.returnValue === 'sim'); });
    document.body.append(d);
    d.showModal();
  });
}

const dh = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
export const data = (s) => dh.format(new Date(s));
export function ha(s) {
  const min = Math.max(0, Math.round((Date.now() - new Date(s)) / 6e4));
  return min < 60 ? `há ${min} min` : min < 2880 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} dias`;
}
export const prioridade = (p) => h('span', { classe: 'pri ' + p }, p);
export const pares = (lista) => h('dl', {}, lista.filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));

export const PAPEL = { coordenacao: 'Coordenação', triagem: 'Triagem', psicologia: 'Psicologia', juridico: 'Jurídico', divulgacao: 'Divulgação' };
export const TIPO = { sexual: 'Assédio ou violência sexual', golpe: 'Golpe ou prejuízo financeiro', pressao: 'Pressão psicológica',
  manipulacao: 'Manipulação espiritual', ameaca: 'Ameaça, perseguição ou chantagem', agressao: 'Agressão física ou privação',
  trabalho: 'Trabalho sem pagamento', exposicao: 'Exposição de dados ou imagens', discriminacao: 'Discriminação ou intolerância religiosa',
  outro: 'Outro', nao_sei: 'Não sabe definir' };
export const SITUACAO = { proposto: 'Convite enviado', aceito: 'Aceito, falta a concordância da vítima', em_atendimento: 'Em atendimento',
  recusado: 'Recusado', expirado: 'Sem resposta no prazo', sem_concordancia: 'A vítima não concordou', interrompido: 'Interrompido', concluido: 'Concluído' };
export const SINAL = { risco_imediato: 'Está em perigo agora', perigo_incerto: 'Não sabe se está em perigo', risco_a_vida: 'Pensa em tirar a própria vida', ameaca_em_curso: 'Ameaça, agressão ou sem poder sair',
  agressao_em_curso: 'Agressão em curso', carcere: 'Cárcere', violencia_sexual_recente: 'Violência sexual recente', contato_continuo: 'A pessoa continua procurando ou perseguindo', chantagem: 'Chantagem', perseguicao: 'Perseguição',
  perda_em_andamento: 'Ainda perde dinheiro', sofrimento_intenso: 'Sofrimento intenso', prazo_juridico: 'Prazo na Justiça' };
export const tipos = (l) => l.map((t) => TIPO[t]).join('; ') || 'Não informado';
export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
