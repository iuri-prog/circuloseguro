// Prova de esforço: o aparelho resolve uma conta antes de enviar. Uma pessoa quase não nota;
// um robô mandando milhares de pedidos, sim. SHA-256 próprio porque o do navegador é lento em repetição.
const K = new Uint32Array(64), H0 = new Uint32Array(8);
(() => {
  let n = 0;
  const frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
  for (let c = 2; n < 64; c++) {
    let primo = true;
    for (let f = 2; f * f <= c; f++) if (c % f === 0) { primo = false; break; }
    if (primo) { if (n < 8) H0[n] = frac(Math.sqrt(c)); K[n++] = frac(Math.cbrt(c)); }
  }
})();
const W = new Uint32Array(64);

export function sha256(bytes) {
  const tam = bytes.length, blocos = new Uint8Array(((tam + 72) >> 6) << 6);
  blocos.set(bytes);
  blocos[tam] = 0x80;
  const v = new DataView(blocos.buffer);
  v.setUint32(blocos.length - 4, tam * 8);
  const H = new Uint32Array(H0);
  for (let p = 0; p < blocos.length; p += 64) {
    for (let i = 0; i < 16; i++) W[i] = v.getUint32(p + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      W[i] = W[i - 16] + W[i - 7] + ((a >>> 7 | a << 25) ^ (a >>> 18 | a << 14) ^ a >>> 3) + ((b >>> 17 | b << 15) ^ (b >>> 19 | b << 13) ^ b >>> 10);
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return H;
}

export async function resolver(desafio) {
  const bits = Number(desafio.split('.')[2]), cod = new TextEncoder();
  for (let n = 0; ; n++) {
    const prova = `${desafio}:${n}`;
    if (sha256(cod.encode(prova))[0] >>> (32 - bits) === 0) return prova;
    // Respira de tempos em tempos para a tela (e o "Sair rápido") continuar respondendo.
    if (n % 2000 === 1999) await new Promise((r) => setTimeout(r));
  }
}
