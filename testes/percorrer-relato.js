// Área da equipe: relato e mensagens. No console da demonstração (npm start).
const ate = async (f, oq) => { for (let i = 0; i < 80; i++) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error('não apareceu: ' + oq); };
export async function relato() {
  const { entrar } = await import('/testes/percorrer.js');
  const texto = () => document.querySelector('main').textContent, bt = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent === t);
  await entrar('03', 'Fila de casos');
  document.querySelector('.fila [aria-label="Abrir CS-B02E4D"]').click(); await ate(() => bt('Abrir relato e mensagens'), 'botão');
  if (/Relato inventado/.test(texto())) throw new Error('relato aberto sem pedir');
  bt('Abrir relato e mensagens').click(); await ate(() => /Relato inventado/.test(texto()) && /lembrei que guardei/.test(texto()), 'relato');
  document.querySelector('[name=texto]').value = 'Resposta <i>fictícia</i>'; bt('Enviar mensagem').click();
  await ate(() => /Resposta <i>fictícia<\/i>/.test(document.querySelector('.mensagens')?.textContent ?? ''), 'mensagem');
  if (!window.axe) await new Promise((ok) => { const s = document.createElement('script'); s.src = '/axe/axe.min.js'; s.onload = ok; document.head.append(s); });
  const v = (await window.axe.run(document)).violations.map((x) => x.id);
  const el = document.documentElement;
  await entrar('01', 'Fila de casos'); [...document.querySelectorAll('nav button')].find((b) => b.textContent === 'Registro de acessos').click();
  await ate(() => /Abriu relato e mensagens/.test(texto()) && /Escreveu para a pessoa/.test(texto()), 'registro');
  return { ok: true, violacoes: v, rolagem: el.scrollWidth > el.clientWidth };
}
