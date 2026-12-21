// Percorre as telas da demonstração no navegador, com axe (acessibilidade) e busca por rolagem lateral.
// No console da demonstração: (await import('/testes/percorrer.js')).percorrer()
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const ate = async (f, oq) => { for (let i = 0; i < 100; i++) { const v = f(); if (v) return v; await espera(50); } throw new Error('não apareceu: ' + oq); };
const bt = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t);
const h1 = () => document.querySelector('h1')?.textContent;

export async function entrar(conta, titulo) {
  if (bt('Sair')) bt('Sair').click();
  await ate(() => h1() === 'Área da equipe', 'acesso');
  document.querySelector('select').value = conta;
  bt('Entrar').click();
  const c = await ate(() => document.querySelector('[name=codigo]'), 'código');
  c.value = '000000';
  (bt('Continuar') ?? bt('Confirmar')).click();
  await ate(() => h1() === titulo, titulo);
}
export async function percorrer() {
  if (!window.axe) await new Promise((ok) => { const s = document.createElement('script'); s.src = '/axe/axe.min.js'; s.onload = ok; document.head.append(s); });
  const problemas = [], vistas = [];
  const conferir = async (nome) => {
    document.querySelectorAll('details').forEach((d) => { d.open = true; });
    const r = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] });
    for (const v of r.violations) problemas.push(`${nome}: ${v.id} (${v.nodes[0].html.slice(0, 120)})`);
    const el = document.documentElement;
    if (el.scrollWidth > el.clientWidth) problemas.push(`${nome}: rolagem lateral ${el.scrollWidth} > ${el.clientWidth}`);
    if (document.activeElement?.tagName !== 'H1') problemas.push(`${nome}: foco em ${document.activeElement?.tagName}`);
    if (location.pathname + location.search + location.hash !== '/') problemas.push(`${nome}: endereço mudou`);
    vistas.push(nome);
  };
  const aba = async (t, titulo = t) => { [...document.querySelectorAll('nav button')].find((b) => b.textContent === t).click(); await ate(() => h1() === titulo, titulo); await conferir(titulo); };
  await entrar('01', 'Fila de casos'); await conferir('Fila');
  for (const c of ['CS-7F3A91', 'CS-B02E4D', 'CS-08E9FC', 'CS-5AC203']) {
    if (h1() !== 'Fila de casos') { bt('Voltar para a fila').click(); await ate(() => h1() === 'Fila de casos', 'fila'); }
    document.querySelector(`.fila [aria-label="Abrir ${c}"]`).click();
    await ate(() => h1() === 'Caso ' + c, c); await conferir(c);
  }
  await aba('Equipe'); await aba('Registro de acessos'); await aba('Estatísticas'); await aba('Situação do portal');
  await entrar('04', 'Convites'); await conferir('Convites'); await aba('Meus casos'); await aba('Disponibilidade');
  await entrar('03', 'Fila de casos'); await conferir('Fila da triagem');
  await entrar('07', 'Estatísticas'); await conferir('Divulgação');
  await entrar('08', 'Cadastro em análise'); await conferir('Em análise');
  await entrar('11', 'Cadastro de voluntário'); await conferir('Cadastro');
  bt('Sair').click(); await ate(() => h1() === 'Área da equipe', 'acesso'); await conferir('Acesso');
  return { telas: vistas.length, problemas };
}

// Fluxo inteiro pelas telas: convite, aceite, concordância, contato, equipe e impedimento.
export async function fluxo() {
  const passos = [];
  const ok = (c, t) => { if (!c) throw new Error('falhou: ' + t); passos.push(t); };
  const texto = () => document.querySelector('main').textContent;
  const abrir = async (c) => { document.querySelector(`.fila [aria-label="Abrir ${c}"]`).click(); await ate(() => h1() === 'Caso ' + c, c); };
  const dialogo = async (t) => { const d = await ate(() => document.querySelector('dialog[open]'), 'diálogo'); [...d.querySelectorAll('button')].find((b) => b.textContent === t).click(); await ate(() => !document.querySelector('dialog'), 'fechar'); };
  await entrar('01', 'Fila de casos'); await abrir('CS-B02E4D');
  bt('Ver voluntários sugeridos').click(); await ate(() => bt('Convidar'), 'sugestões');
  ok(document.querySelector('.itens h3').textContent.includes('Zeta'), 'mesma UF aparece primeiro');
  bt('Convidar').click(); await ate(() => /Confira o conflito/.test(document.querySelector('#aviso').textContent), 'aviso'); ok(true, 'sem conferir conflito, não convida');
  document.querySelector('.itens input[type=checkbox]').click(); bt('Convidar').click(); await ate(() => /Convite enviado, responde/.test(texto()), 'convite'); ok(true, 'convite enviado');
  await entrar('10', 'Convites'); ok(/CS-B02E4D/.test(texto()) && !/exemplo.invalid/.test(texto()), 'voluntário vê só o resumo');
  bt('Aceitar').click(); await ate(() => /Nenhum convite/.test(texto()), 'aceite');
  [...document.querySelectorAll('nav button')][1].click(); await ate(() => h1() === 'Meus casos', 'meus casos'); ok(!bt('Ver contato'), 'contato bloqueado antes da concordância');
  await entrar('03', 'Fila de casos'); await abrir('CS-B02E4D'); ok(!/Impedimentos/.test(texto()), 'triagem não vê impedimentos');
  bt('A vítima concordou').click(); await ate(() => /Em atendimento/.test(texto()), 'concordância');
  await entrar('10', 'Convites'); [...document.querySelectorAll('nav button')][1].click(); await ate(() => bt('Ver contato'), 'botão'); bt('Ver contato').click(); await ate(() => /pessoa02@exemplo/.test(texto()), 'contato'); ok(true, 'contato liberado depois da concordância');
  await entrar('01', 'Fila de casos'); [...document.querySelectorAll('nav button')][1].click(); await ate(() => h1() === 'Equipe', 'equipe');
  for (let i = 0; i < 4; i++) {
    const cx = [...document.querySelectorAll('fieldset')][0].querySelectorAll('input')[i]; cx.focus(); cx.scrollIntoView({ block: 'center' }); const y = scrollY; cx.click();
    await ate(() => { const n = document.querySelector('fieldset').querySelectorAll('input')[i]; return n !== cx && n.checked; }, 'etapa ' + i);
    ok(Math.abs(scrollY - y) < 5, `etapa ${i + 1} rolagem ${y} -> ${scrollY}`); ok(document.activeElement === document.querySelector('fieldset').querySelectorAll('input')[i], 'etapa ' + (i + 1) + ' mantém lugar e foco');
  }
  bt('Aprovar').click(); await dialogo('Liberar acesso'); await ate(() => /Equipe ativa \(9\)/.test(texto()), 'aprovado'); ok(true, 'cadastro aprovado só com as 4 etapas');
  [...document.querySelectorAll('nav button')][0].click(); await ate(() => h1() === 'Fila de casos', 'fila'); await abrir('CS-D47B60');
  [...document.querySelectorAll('details')].forEach((d) => { d.open = true; });
  const alfa = [...document.querySelectorAll('.marcar')].find((l) => /Alfa/.test(l.textContent)).querySelector('input'); alfa.focus(); alfa.click(); await dialogo('Marcar');
  await ate(() => /Interrompido/.test(texto()), 'interrompido'); ok(document.querySelector('details').open, 'impedimento marcado e atendimento interrompido');
  await entrar('04', 'Convites'); [...document.querySelectorAll('nav button')][1].click(); await ate(() => h1() === 'Meus casos', 'meus'); ok(!/CS-D47B60/.test(texto()), 'caso sumiu para a pessoa impedida');
  bt('Sair').click(); await ate(() => h1() === 'Área da equipe', 'saiu'); history.back(); await espera(300); ok(h1() === 'Área da equipe', 'voltar depois de sair não mostra nada');
  return passos;
}
