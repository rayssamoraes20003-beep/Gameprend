// Migra os dados do JSONBin antigo para o novo armazenamento (Netlify Blobs).
//
// 1) Baixe o conteúdo do bin antigo (JSONBin > Export) e salve como exportacao.json
//    (formato: { "usuarios": [ { id, nome, email, senha, comercio } ] }).
// 2) Rode:  NETLIFY_SITE_ID=... NETLIFY_AUTH_TOKEN=... node scripts/migrar-jsonbin.mjs exportacao.json
//    (use --simular para só testar, sem gravar nada)
// 3) REVOGUE a chave antiga do JSONBin e apague o bin e o arquivo exportacao.json (contém senhas em texto puro).
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { getStore } from '@netlify/blobs';
import { usarStore, criarStoreMemoria, store } from '../netlify/functions/lib/store.mjs';
import { hashSenha, sha256 } from '../netlify/functions/lib/security.mjs';
import { TIPOS, MISSOES, GESTAO, jogoVazio } from '../netlify/functions/lib/jogo.mjs';

const args = process.argv.slice(2);
const simular = args.includes('--simular');
const arquivo = args.find(a => !a.startsWith('--'));
if (!arquivo) { console.error('Uso: node scripts/migrar-jsonbin.mjs exportacao.json [--simular]'); process.exit(1); }

if (simular) usarStore(criarStoreMemoria());
else {
  const { NETLIFY_SITE_ID: siteID, NETLIFY_AUTH_TOKEN: token } = process.env;
  if (!siteID || !token) { console.error('Defina NETLIFY_SITE_ID e NETLIFY_AUTH_TOKEN.'); process.exit(1); }
  usarStore(getStore({ name: 'gameprende', siteID, token, consistency: 'strong' }));
}

const dados = JSON.parse(readFileSync(arquivo, 'utf8'));
let ok = 0, pulados = 0;
for (const u of dados.usuarios || []) {
  const email = String(u.email || '').trim().toLowerCase();
  if (!email || !u.senha || !u.nome) { pulados++; continue; }
  const id = randomUUID();
  const reserva = await store().setJSON(`email:${sha256(email)}`, { id }, { onlyIfNew: true });
  if (!reserva.modified) { console.log('já existe, ignorado:', email); pulados++; continue; }

  let comercio = null, jogo = jogoVazio();
  const c = u.comercio;
  if (c && typeof c === 'object') {
    const tipo = TIPOS[c.tipo] ? c.tipo : 'Outro';
    comercio = {
      nome: String(c.nome || 'Meu Comércio').slice(0, 60), tipo, icone: TIPOS[tipo], descricao: String(c.descricao || '—').slice(0, 300),
      xp: Number(c.xp) || 0, caixa: Number.isFinite(Number(c.caixa)) ? Number(c.caixa) : 10000,
      missoesCompletas: (Array.isArray(c.missoesCompletas) ? c.missoesCompletas : []).filter(m => MISSOES[m]),
      decisoesGestao: Array.isArray(c.decisoesGestao) && c.decisoesGestao.length === GESTAO.length ? c.decisoesGestao.map(Number) : [],
    };
    if (Number.isFinite(Number(c.lucro))) comercio.lucro = Number(c.lucro);
    if (c.desafioCompleto) comercio.desafioCompleto = true;
    jogo.base = { pontos: Math.max(0, Number(c.pontos) || 0), rodadas: Math.min(20, Math.max(0, (Number(c.rodadaAtual) || 1) - 1)) };
  }
  await store().setJSON(`user:${id}`, { id, nome: String(u.nome).slice(0, 80), email, senha: await hashSenha(String(u.senha)), comercio, jogo, criadoEm: Date.now(), migrado: true });
  ok++;
}
console.log(`${simular ? '[simulação] ' : ''}Migrados: ${ok} · ignorados: ${pulados}`);
