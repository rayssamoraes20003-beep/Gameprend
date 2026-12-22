import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.SESSION_SECRET = 'x'.repeat(40);
process.env.PROFESSOR_PASSWORD = 'segredo-do-prof';
delete process.env.ANTHROPIC_API_KEY;
const { usarStore, criarStoreMemoria } = await import('../netlify/functions/lib/store.mjs');
usarStore(criarStoreMemoria());
const api = (await import('../netlify/functions/api.mjs')).default;
const J = await import('../netlify/functions/lib/jogo.mjs');

const H = 'http://t.local';
async function chamar(metodo, rota, corpo, cookies = '') {
  const req = new Request(H + '/api' + rota, { method: metodo, headers: { 'content-type': 'application/json', cookie: cookies, 'x-nf-client-connection-ip': '1.2.3.4' }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const res = await api(req, {});
  const sc = res.headers.getSetCookie?.() ?? [];
  return { status: res.status, body: await res.json(), cookie: sc.map(c => c.split(';')[0]).join('; ') };
}
async function novoAluno(email) {
  await chamar('POST', '/cadastro', { nome: 'Ana', email, senha: 'abc123' });
  return (await chamar('POST', '/login', { email, senha: 'abc123' })).cookie;
}

test('cadastro, e-mail duplicado e login', async () => {
  assert.equal((await chamar('POST', '/cadastro', { nome: 'Ana', email: 'a@x.com', senha: 'abc123' })).status, 201);
  assert.equal((await chamar('POST', '/cadastro', { nome: 'Ana', email: 'A@x.com', senha: 'abc123' })).status, 409);
  assert.equal((await chamar('POST', '/cadastro', { nome: 'Ana', email: 'b@x.com', senha: '123' })).status, 400);
  const bad = await chamar('POST', '/login', { email: 'a@x.com', senha: 'errada' });
  assert.equal(bad.status, 401);
  const ok = await chamar('POST', '/login', { email: 'a@x.com', senha: 'abc123' });
  assert.equal(ok.status, 200);
  assert.ok(!JSON.stringify(ok.body).includes('abc123') && !('senha' in ok.body.usuario));
});

test('sem cookie não acessa nada', async () => {
  assert.equal((await chamar('GET', '/me')).status, 401);
  assert.equal((await chamar('GET', '/ranking')).status, 401);
  assert.equal((await chamar('PUT', '/comercio', { comercio: {} })).status, 401);
});

test('cookie adulterado é recusado', async () => {
  const c = await novoAluno('c@x.com');
  assert.equal((await chamar('GET', '/me', undefined, c.replace(/.$/, m => (m === 'A' ? 'B' : 'A')))).status, 401);
});

test('rate limit no login', async () => {
  await chamar('POST', '/cadastro', { nome: 'Rl', email: 'rl@x.com', senha: 'abc123' });
  let ultimo;
  for (let i = 0; i < 9; i++) ultimo = await chamar('POST', '/login', { email: 'rl@x.com', senha: 'x' + i });
  assert.equal(ultimo.status, 429);
});

test('comércio: valida tipo, ícone vem do servidor e tentativas de trapaça são ignoradas', async () => {
  const c = await novoAluno('d@x.com');
  assert.equal((await chamar('POST', '/comercio/criar', { nome: 'X', tipo: 'Hacker', descricao: 'd' }, c)).status, 400);
  const r = await chamar('POST', '/comercio/criar', { nome: '<img src=x onerror=alert(1)>', tipo: 'Padaria', icone: '💀', descricao: 'd', pontos: 9999, xp: 9999 }, c);
  assert.equal(r.body.comercio.icone, '🍞'); assert.equal(r.body.comercio.pontos, 0); assert.equal(r.body.comercio.xp, 0);
  const t = await chamar('PUT', '/comercio', { comercio: { pontos: 99999, xp: 99999, caixa: 1e9, rodadaAtual: 20, missoesCompletas: ['inexistente'] } }, c);
  assert.equal(t.body.comercio.pontos, 0); assert.equal(t.body.comercio.xp, 0); assert.equal(t.body.comercio.caixa, 10000);
  assert.deepEqual(t.body.comercio.missoesCompletas, []);
});

test('missão: ganho limitado ao teto da recompensa', async () => {
  const c = await novoAluno('e@x.com');
  await chamar('POST', '/comercio/criar', { nome: 'M', tipo: 'Mercado', descricao: 'd' }, c);
  const r = await chamar('PUT', '/comercio', { comercio: { missoesCompletas: ['sociologia'], xp: 5000, caixa: 999999 } }, c);
  assert.equal(r.body.comercio.xp, 100); assert.equal(r.body.comercio.caixa, 10200);
  const r2 = await chamar('PUT', '/comercio', { comercio: { missoesCompletas: ['sociologia'], xp: 5000, caixa: 999999 } }, c);
  assert.equal(r2.body.comercio.xp, 100);
});

test('gestão: efeitos calculados pelo servidor, uma única vez', async () => {
  const c = await novoAluno('f@x.com');
  await chamar('POST', '/comercio/criar', { nome: 'G', tipo: 'Outro', descricao: 'd' }, c);
  const dec = [2, 0, 0, 0, 0, 0];
  const esp = dec.reduce((s, d, i) => ({ xp: s.xp + J.GESTAO[i][d].xp, caixa: s.caixa + J.GESTAO[i][d].caixa }), { xp: 0, caixa: 10000 });
  const r = await chamar('PUT', '/comercio', { comercio: { decisoesGestao: dec, xp: 99999, caixa: 99999 } }, c);
  assert.equal(r.body.comercio.xp, esp.xp); assert.equal(r.body.comercio.caixa, esp.caixa);
  const r2 = await chamar('PUT', '/comercio', { comercio: { decisoesGestao: [2, 2, 2, 2, 2, 2] } }, c);
  assert.equal(r2.body.comercio.xp, esp.xp);
  assert.equal((await chamar('PUT', '/comercio', { comercio: { decisoesGestao: [9, 9, 9, 9, 9, 9] } }, (await novoAluno('g@x.com')))).status, 409);
});

test('rodada: gabarito não vai ao cliente; pontos calculados no servidor; sem resposta repetida', async () => {
  const c = await novoAluno('h@x.com');
  await chamar('POST', '/comercio/criar', { nome: 'R', tipo: 'Padaria', descricao: 'd' }, c);
  assert.equal((await chamar('GET', '/rodada?n=2', undefined, c)).status, 409);
  const g = await chamar('GET', '/rodada?n=1', undefined, c);
  assert.equal(g.status, 200);
  const txt = JSON.stringify(g.body);
  assert.ok(!txt.includes('"correta"') && !txt.includes('feedback') && !txt.includes('enigma'));
  assert.equal(g.body.questoes.length, 6);
  const q0 = J.QUESTOES[1][0];
  const r = await chamar('POST', '/rodada/responder', { rodada: 1, idx: 0, escolha: q0.correta }, c);
  assert.equal(r.body.acertou, true); assert.ok(r.body.pts >= 10 && r.body.pts <= 15);
  assert.equal((await chamar('POST', '/rodada/responder', { rodada: 1, idx: 0, escolha: q0.correta }, c)).status, 409);
  const errada = await chamar('POST', '/rodada/responder', { rodada: 1, idx: 1, escolha: (J.QUESTOES[1][1].correta + 1) % 4 }, c);
  assert.equal(errada.body.pts, 0);
  // discursiva (idx 5 da rodada 1) com avaliação local
  const d = await chamar('POST', '/rodada/discursiva', { rodada: 1, idx: 5, resposta: 'Misturar finanças impede saber o lucro real do negócio e o controle do caixa.' }, c);
  assert.equal(d.status, 200); assert.ok(d.body.nota >= 0 && d.body.nota <= 100);
  // completar a rodada libera a próxima
  for (const i of [2, 3, 4]) await chamar('POST', '/rodada/responder', { rodada: 1, idx: i, escolha: J.QUESTOES[1][i].correta }, c);
  const me = await chamar('GET', '/me', undefined, c);
  assert.equal(me.body.usuario.comercio.rodadasConcluidas, 1);
  assert.equal((await chamar('GET', '/rodada?n=2', undefined, c)).status, 200);
});

test('ranking mostra pontos do servidor e não expõe e-mail/senha', async () => {
  const c = await novoAluno('i@x.com');
  await chamar('POST', '/comercio/criar', { nome: 'Rank', tipo: 'Mercado', descricao: 'd' }, c);
  const r = await chamar('GET', '/ranking', undefined, c);
  assert.equal(r.status, 200);
  const txt = JSON.stringify(r.body);
  assert.ok(!txt.includes('@x.com') && !txt.includes('scrypt'));
});

test('professor: só com senha do servidor', async () => {
  assert.equal((await chamar('GET', '/professor/turma')).status, 401);
  const aluno = await novoAluno('j@x.com');
  assert.equal((await chamar('GET', '/professor/turma', undefined, aluno)).status, 401);
  assert.equal((await chamar('POST', '/professor/login', { senha: 'professor123' })).status, 401);
  const ok = await chamar('POST', '/professor/login', { senha: 'segredo-do-prof' });
  assert.equal(ok.status, 200);
  const t = await chamar('GET', '/professor/turma', undefined, ok.cookie);
  assert.equal(t.status, 200); assert.ok(t.body.totalAlunos >= 1);
  assert.ok(!JSON.stringify(t.body).includes('scrypt'));
});

test('CSRF: origem diferente e content-type errado são recusados', async () => {
  const r1 = await api(new Request(H + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.com' }, body: '{}' }), {});
  assert.equal(r1.status, 403);
  const r2 = await api(new Request(H + '/api/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' }), {});
  assert.equal(r2.status, 415);
});
