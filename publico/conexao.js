// Envio direto ao Supabase, sem biblioteca, sem cookie e sem guardar nada no aparelho.
const GENERICO = 'Não conseguimos enviar agora. O que você escreveu continua aqui: confira a internet e tente de novo. Se houver perigo, ligue 190.';

export class Aviso extends Error {}
export function traduzir(e) {
  // Só repete mensagens escritas por nós no banco.
  return new Aviso(['22023', 'P0002'].includes(e?.code) ? e.message : GENERICO);
}

export async function conectar({ url, chavePublica }) {
  return async (nome, args = {}) => {
    let r, corpo;
    try {
      r = await fetch(`${url}/rest/v1/rpc/${nome}`, {
        method: 'POST', body: JSON.stringify(args), credentials: 'omit', cache: 'no-store',
        headers: { apikey: chavePublica, 'content-type': 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      corpo = r.status === 204 ? null : await r.json();
    } catch { throw new Aviso(GENERICO); }
    if (!r.ok) throw traduzir(corpo);
    return corpo;
  };
}
