import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../public/gameprende/niveis.js', import.meta.url), 'utf8');
const { getNivel } = new Function(src + '; return { getNivel };')();
test('níveis por XP', () => {
  assert.equal(getNivel(0).nome, 'Estagiário');
  assert.equal(getNivel(199).nome, 'Estagiário');
  assert.equal(getNivel(200).nome, 'Assistente');
  assert.equal(getNivel(2000).nome, 'CEO');
  assert.equal(getNivel(2000).progresso, 100);
  assert.equal(getNivel(350).faltam, 150);
});

import * as J from '../netlify/functions/lib/jogo.mjs';
test('dados migrados: base de pontos e rodadas é respeitada', () => {
  const jogo = { ...J.jogoVazio(), base: { pontos: 150, rodadas: 3 } };
  assert.equal(J.concluidas(jogo), 3);
  assert.equal(J.pontosTotais(jogo), 150);
  assert.doesNotThrow(() => J.validarRodada(jogo, 4));
  assert.throws(() => J.validarRodada(jogo, 5));
});
