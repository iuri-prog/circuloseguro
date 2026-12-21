// Conversa com o Supabase. A demonstração tem um arquivo com as mesmas funções.
const GENERICO = 'Não foi possível concluir agora. Confira a internet e tente de novo.';

export class Aviso extends Error {}

export function traduzir(e) {
  const texto = e?.message ?? '';
  // Mensagens escritas por nós no banco usam estes códigos.
  if (['42501', '22023', 'P0002'].includes(e?.code) && !/permission denied/i.test(texto)) return new Aviso(texto);
  if (e?.code === '23514' || e?.code === '23502') return new Aviso('Algum campo está vazio, curto ou longo demais. Confira e envie de novo.');
  return new Aviso(GENERICO);
}

const carregar = (src) => new Promise((ok, erro) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => erro(new Aviso(GENERICO));
  document.head.append(s);
});

export async function conectar({ url, chavePublica }) {
  await carregar('vendor/supabase.js');
  const cli = window.supabase.createClient(url, chavePublica, {
    // sessionStorage: fechar a aba encerra a sessão neste aparelho.
    auth: { storage: window.sessionStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
  });
  let recuperando = false;
  cli.auth.onAuthStateChange((evento) => { if (evento === 'PASSWORD_RECOVERY') recuperando = true; });
  const destino = () => location.origin + location.pathname;
  const ver = ({ data, error }, msg) => { if (error) throw new Aviso(msg ?? GENERICO); return data; };

  return {
    demo: false,
    // 'entrar' | 'cadastrar-2f' | 'codigo' | 'nova-senha' | 'dentro'
    async etapa() {
      const { session } = ver(await cli.auth.getSession());
      if (!session) return 'entrar';
      const nivel = ver(await cli.auth.mfa.getAuthenticatorAssuranceLevel());
      if (nivel.currentLevel === 'aal2') return recuperando ? 'nova-senha' : 'dentro';
      return ver(await cli.auth.mfa.listFactors()).totp.length ? 'codigo' : 'cadastrar-2f';
    },
    async entrar(email, password) {
      ver(await cli.auth.signInWithPassword({ email, password }), 'E-mail ou senha não conferem, ou o e-mail ainda não foi confirmado.');
    },
    async criarConta(email, password) {
      ver(await cli.auth.signUp({ email, password, options: { emailRedirectTo: destino() } }),
        'Não foi possível criar a conta. Use uma senha com 12 caracteres ou mais e tente de novo.');
    },
    async pedirNovaSenha(email) {
      // Mesma resposta exista ou não a conta.
      await cli.auth.resetPasswordForEmail(email, { redirectTo: destino() });
    },
    async trocarSenha(password) {
      ver(await cli.auth.updateUser({ password }), 'Não foi possível trocar. Use uma senha nova, com 12 caracteres ou mais.');
      recuperando = false;
    },
    async iniciar2f() {
      const { all } = ver(await cli.auth.mfa.listFactors());
      for (const f of all.filter((x) => x.status === 'unverified')) await cli.auth.mfa.unenroll({ factorId: f.id });
      const d = ver(await cli.auth.mfa.enroll({ factorType: 'totp', issuer: 'Equipe' })); // nome curto: menos quadradinhos no QR
      return { id: d.id, qr: d.totp.qr_code.replace('<svg ', '<svg shape-rendering="crispEdges" '), segredo: d.totp.secret };
    },
    async verificar(codigo, id) {
      const factorId = id ?? ver(await cli.auth.mfa.listFactors()).totp[0]?.id;
      ver(await cli.auth.mfa.challengeAndVerify({ factorId, code: codigo }), 'Código incorreto ou vencido. Use o código que aparece agora no aplicativo.');
    },
    async sair() {
      await cli.auth.signOut({ scope: 'local' });
      window.sessionStorage.clear();
    },
    async rpc(nome, args = {}) {
      const { data, error } = await cli.rpc(nome, args);
      if (error) throw traduzir(error);
      return data;
    },
  };
}
