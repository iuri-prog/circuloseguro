// Percorre o portal público na demonstração (npm run publico), com axe em cada tela.
// No console: (await import('/testes/percorrer-publico.js')).percorrer()
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const ate = async (f, oq) => { for (let i = 0; i < 80; i++) { const v = f(); if (v) return v; await espera(50); } throw new Error('não apareceu: ' + oq + ' (tela: ' + h1() + ')'); };
const h1 = () => document.querySelector('main h1')?.textContent;
const texto = () => document.querySelector('main').textContent;
const bt = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith(t));
const marcar = (t) => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.startsWith(t)); if (!l) throw new Error('sem opção ' + t); l.querySelector('input').click(); };
const escrever = (t, v) => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.startsWith(t)); const c = document.getElementById(l.htmlFor); c.value = v; c.dispatchEvent(new Event('input')); };

export async function percorrer() {
  if (!window.axe) await new Promise((ok) => { const s = document.createElement('script'); s.src = '/axe/axe.min.js'; s.onload = ok; document.head.append(s); });
  const problemas = [], passos = [];
  const ok = (c, t) => { if (!c) throw new Error('falhou: ' + t + ' (tela: ' + h1() + ')'); passos.push(t); };
  let telas = 0;
  const conferir = async (titulo) => {
    await ate(() => h1() === titulo, titulo);
    document.querySelectorAll('details').forEach((d) => { d.open = true; });
    const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
    for (const v of r.violations) problemas.push(`${titulo}: ${v.id} (${v.nodes[0].html.slice(0, 110)})`);
    const el = document.documentElement;
    if (el.scrollWidth > el.clientWidth) problemas.push(`${titulo}: rolagem lateral`);
    if (location.pathname + location.search + location.hash !== '/' || document.title !== 'Círculo Seguro') problemas.push(`${titulo}: endereço ou título revela a tela`);
    const s = document.getElementById('sair').getBoundingClientRect();
    if (s.top < 0 || s.bottom > innerHeight || s.width < 44) problemas.push(`${titulo}: Sair rápido fora da tela`);
    telas++;
  };
  const vai = async (b, titulo) => { bt(b).click(); await conferir(titulo); };

  await conferir('Círculo Seguro');
  // Pedido de ajuda com perigo incerto
  await vai('Preciso de ajuda', 'Preciso de ajuda');
  bt('Continuar').click(); await ate(() => /Escolha uma opção/.test(texto()), 'erro');
  marcar('Não sei'); await vai('Continuar', 'Ligue 190 agora'); await vai('Deixar meu contato', 'Sua idade');
  marcar('Não'); await vai('Continuar', 'Como falar com você');
  bt('Pedir ajuda').click(); await ate(() => /Informe um contato seguro/.test(texto()), 'erro de contato');
  escrever('Como podemos', 'Apelido Teste'); escrever('Qual contato', 'teste@exemplo.invalid');
  bt('Pedir ajuda').click(); await ate(() => /marque a autorização/.test(texto()), 'erro de autorização');
  marcar('Autorizo'); await vai('Pedir ajuda', 'Recebemos seu pedido');
  const codigoAjuda = document.querySelector('.codigo').textContent;
  ok(!document.querySelector('input') && /Apelido Teste/.test(texto()), 'pedido de ajuda enviado');
  await vai('Voltar ao início', 'Círculo Seguro');

  // Menor de 18 não abre o relato
  await vai('Quero fazer um relato', 'Antes de começar'); await vai('Começar', 'Você');
  marcar('Sim'); await vai('Continuar', 'Que bom que você procurou ajuda');
  ok(/Disque 100/.test(texto()) && !document.querySelector('textarea'), 'menor de 18 não chega ao relato');
  await vai('Deixar meu contato', 'Seu contato'); await vai('Voltar', 'Que bom que você procurou ajuda'); await vai('Voltar', 'Você');

  // Relato anônimo completo, preenchendo contato antes e mudando de ideia
  document.querySelectorAll('fieldset')[0].querySelectorAll('input')[1].click();
  marcar('A pessoa que viveu'); marcar('Me identificar'); escrever('Qual contato', 'mudei-de-ideia@exemplo.invalid'); marcar('Ficar anônimo');
  await vai('Continuar', 'Agora'); ok(/Passo 2 de 7/.test(texto()), 'contagem sem o passo do golpe');
  marcar('Penso em tirar'); marcar('Ainda estou perdendo'); await ate(() => /188 \(CVV\)/.test(texto()) && /80 dias/.test(texto()), 'orientações');
  await conferir('Agora'); await vai('Continuar', 'O que aconteceu?'); marcar('Golpe'); marcar('Manipulação');
  await vai('Continuar', 'Com suas palavras'); escrever('Conte', 'Texto fictício <b>do teste</b>.');
  bt('Desistir').click(); await conferir('Quer mesmo desistir?'); bt('Continuar o relato').click(); await ate(() => h1() === 'Com suas palavras', 'volta');
  ok(document.querySelector('textarea').value.includes('fictício'), 'desistir e voltar atrás mantém o texto');
  await vai('Continuar', 'Sobre o dinheiro'); escrever('Valor', 'R$ 10'); await vai('Continuar', 'Se você lembrar'); await vai('Pular', 'Sobre a pessoa ou o grupo');
  escrever('Nome ou apelido', 'Coordenador Fictício Dois'); await vai('Continuar', 'O que você autoriza');
  ok([...document.querySelectorAll('input')].every((i) => !i.checked), 'nenhuma autorização vem marcada');
  history.back(); await conferir('Sobre a pessoa ou o grupo'); ok(true, 'voltar do celular volta um passo'); await vai('Continuar', 'O que você autoriza');
  marcar('Apoio'); marcar('Dossiê'); await vai('Continuar', 'Revisar e enviar');
  ok(/Texto fictício <b>do teste<\/b>/.test(texto()) && !document.querySelector('main b') && !/mudei-de-ideia/.test(texto()), 'revisão mostra o texto como texto e sem o contato');
  await vai('Enviar relato', 'Obrigado por confiar em nós');
  const codigo = document.querySelector('.codigo').textContent;
  const db = window.bancoDeTeste;
  const c = (await db.query(`select c.*, r.texto, r.detalhes, (select count(*)::int from privado.identidades i where i.caso_id = c.id) ident,
    (select count(*)::int from privado.impedimentos i where i.caso_id = c.id) imp from privado.casos c join privado.relatos r on r.caso_id = c.id order by c.criado_em desc limit 1`)).rows[0];
  ok(c.anonimo && c.ident === 0 && c.prioridade_sugerida === 'P0' && c.detalhes.valor === 'R$ 10' && c.imp === 1, 'banco: anônimo, sem contato, P0 e pessoa da equipe impedida');
  await vai('Voltar ao início', 'Círculo Seguro');

  // Código
  await vai('Já tenho um código', 'Já tenho um código'); escrever('Seu código', 'AAAA'); bt('Abrir').click(); await ate(() => /não encontrado/.test(texto()), 'código errado');
  escrever('Seu código', codigo.toLowerCase().replaceAll('-', '')); await vai('Abrir', 'Seu relato');
  ok(!/Texto fictício/.test(texto()), 'relato não aparece com o código');
  marcar('Acrescentar'); escrever('Escreva aqui', 'Mais um detalhe fictício.'); bt('Enviar').click(); await ate(() => /Você acrescentou algo/.test(texto()), 'adendo'); await conferir('Seu relato');
  document.querySelector('[aria-label^="Retirar: Dossiê"]').click(); await ate(() => /Dossiê para autoridades: você não autorizou/.test(texto()), 'retirada'); ok(true, 'autorização retirada pelo código');
  await vai('Fechar', 'Círculo Seguro'); await vai('Já tenho um código', 'Já tenho um código'); escrever('Seu código', codigoAjuda); await vai('Abrir', 'Seu pedido');
  await vai('Como guardar provas', 'Como guardar provas'); await vai('Privacidade', 'Privacidade'); await vai('Voltar ao início', 'Círculo Seguro'); await vai('Quero ser voluntário', 'Quero ser voluntário'); await vai('Voltar ao início', 'Círculo Seguro');
  ok(localStorage.length + sessionStorage.length === 0 && document.cookie === '', 'nada guardado no aparelho');
  return { telas, passos, problemas };
}
