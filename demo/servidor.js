// Servidor só para este computador.
//   npm start      demonstração, dados fictícios, sem internet
//   npm run real   portal ligado ao Supabase de portal/config.js
// Com --publico, abre o portal público (npm run publico / npm run publico:real).
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const real = process.argv.includes('--real');
const publico = process.argv.includes('--publico');
const site = publico ? 'publico' : 'portal';
const porta = Number(process.env.PORT) || (publico ? 4174 : 4173);
const raiz = fileURLToPath(new URL('../', import.meta.url));
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const CSP_DEMO = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'";
const PASTAS = real ? [['/', site]] : [['/pglite/', 'node_modules/@electric-sql/pglite/dist'], ['/axe/', 'node_modules/axe-core'], ['/demo/', 'demo'], ['/testes/', 'testes'], ['/', site]];

async function sqlDaDemo() {
  const m = (await readdir(join(raiz, 'supabase/migrations'))).filter((f) => f.endsWith('.sql')).sort().map((f) => 'supabase/migrations/' + f);
  return Promise.all(['demo/simular_supabase.sql', ...m, 'demo/dados_ficticios.sql'].map((f) => readFile(join(raiz, f), 'utf8')));
}

createServer(async (req, res) => {
  const responder = (status, tipo, corpo) => {
    res.writeHead(status, { 'content-type': tipo, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' });
    res.end(corpo);
  };
  try {
    let caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (caminho === '/') caminho = '/index.html';
    if (!real && caminho === '/demo/sql') return responder(200, 'application/json', JSON.stringify(await sqlDaDemo()));
    if (!real && caminho === '/config.js') {
      const original = await readFile(join(raiz, site, 'config.js'), 'utf8');
      return responder(200, TIPOS['.js'], original.replace('export default {', 'export default { demo: true,'));
    }
    const [prefixo, pasta] = PASTAS.find(([p]) => caminho.startsWith(p));
    const base = join(raiz, pasta) + sep;
    const arquivo = normalize(join(base, caminho.slice(prefixo.length)));
    if (!arquivo.startsWith(base)) return responder(404, 'text/plain', 'Não encontrado');
    let corpo = await readFile(arquivo);
    if (!real && caminho === '/index.html') corpo = corpo.toString().replace(/(Content-Security-Policy" content=")[^"]*/, (_, a) => a + CSP_DEMO);
    responder(200, TIPOS[extname(arquivo)] ?? 'application/octet-stream', corpo);
  } catch { responder(404, 'text/plain; charset=utf-8', 'Não encontrado'); }
}).listen(porta, '127.0.0.1', () => console.log(`Portal ${publico ? 'público' : 'da equipe'} ${real ? 'ligado ao Supabase' : 'de demonstração'}: http://localhost:${porta}`));
