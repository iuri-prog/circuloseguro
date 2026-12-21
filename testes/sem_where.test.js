// O Supabase recusa, vindo do site, UPDATE ou DELETE sem WHERE. O banco de testes não tem essa trava,
// então este teste procura esses comandos nas funções que o site pode chamar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { novoBanco } from './banco.js';

const { db } = await novoBanco();
// Rodam só pelo agendador do banco, onde a trava não vale; ou estão paradas (Telegram desligado).
const FORA = new Set(['privado.rotina', 'privado.avisar_p0', 'public.cs_telegram_codigo', 'public.cs_telegram_procurar', 'public.cs_confirmar_alerta']);

test('nenhuma função chamada pelo site altera sem WHERE', async () => {
  const { rows } = await db.query(`select n.nspname || '.' || p.proname nome, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'privado')`);
  const ruins = [];
  for (const { nome, prosrc } of rows) {
    if (FORA.has(nome)) continue;
    const semComentario = prosrc.replace(/--[^\n]*/g, '');
    for (const m of semComentario.matchAll(/\b(update\s+\S+\s+set|delete\s+from)\b[^;]*;/gis))
      if (!/\bwhere\b/i.test(m[0])) ruins.push(`${nome}: ${m[0].replace(/\s+/g, ' ').slice(0, 80)}`);
  }
  assert.deepEqual(ruins, []);
});
