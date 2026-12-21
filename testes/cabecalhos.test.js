import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Script novo ou endereço novo sem liberar em _headers deixa o site em branco.
for (const [pasta, enderecos] of Object.entries({ publico: ['circulodeapoio.org', 'circuloseguro-apoio.netlify.app'], portal: ['equipe.circulodeapoio.org', 'circuloseguro-equipe.netlify.app'] }))
  test(`${pasta}: todos os scripts, e só eles, estão liberados em cada endereço`, () => {
    const arquivos = readdirSync(new URL(`../${pasta}/`, import.meta.url), { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) => f.endsWith('.js'));
    const esperado = enderecos.flatMap((e) => arquivos.map((f) => `https://${e}/${f}`)).sort();
    const linha = readFileSync(new URL(`../${pasta}/_headers`, import.meta.url), 'utf8').match(/script-src ([^;\r\n]*)/)[1];
    assert.deepEqual(linha.trim().split(' ').sort(), esperado);
  });
