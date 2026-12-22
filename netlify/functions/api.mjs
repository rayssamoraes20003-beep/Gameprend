import { randomUUID } from 'node:crypto';
import { store, lerJSON, atualizar, listarChaves } from './lib/store.mjs';
import { hashSenha, conferirSenha, igual, sha256, assinar, verificar, lerCookies, cookie, ipDe, limitar } from './lib/security.mjs';
import * as J from './lib/jogo.mjs';

const SESSAO_SEG = 7 * 24 * 3600, PROF_SEG = 8 * 3600;
const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

const emailOk = e => /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120;
const userKey = id => `user:${id}`;
const emailKey = e => `email:${sha256(e)}`;

async function corpo(req) {
  try { const b = await req.json(); return b && typeof b === 'object' ? b : {}; } catch { throw J.erro(400, 'Requisição inválida.'); }
}

function exigirOrigemSegura(req) {
  if (req.method === 'GET') return;
  if (!(req.headers.get('content-type') || '').includes('application/json')) throw J.erro(415, 'Tipo de conteúdo inválido.');
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(req.url).host) throw J.erro(403, 'Origem não permitida.');
}

async function usuarioLogado(req) {
  const p = verificar(lerCookies(req).gp_s);
  if (!p || p.role !== 'aluno') throw J.erro(401, 'Não autenticado');
  const r = await lerJSON(userKey(p.uid));
  if (!r) throw J.erro(401, 'Não autenticado');
  return r.data;
}

function exigirProfessor(req) {
  const p = verificar(lerCookies(req).gp_p);
  if (!p || p.role !== 'professor') throw J.erro(401, 'Acesso restrito ao professor.');
}

const visaoUsuario = u => ({ id: u.id, nome: u.nome, email: u.email, comercio: J.comercioPublico(u) });

async function todosUsuarios() {
  const chaves = await listarChaves('user:');
  const out = [];
  for (let i = 0; i < chaves.length; i += 25) {
    const lote = await Promise.all(chaves.slice(i, i + 25).map(async k => (await lerJSON(k))?.data));
    out.push(...lote.filter(Boolean));
  }
  return out;
}

async function rotear(req, context) {
  const url = new URL(req.url);
  const rota = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  const m = req.method;
  exigirOrigemSegura(req);

  // ── Cadastro / login ──
  if (rota === '/cadastro' && m === 'POST') {
    const b = await corpo(req);
    const nome = String(b.nome || '').trim().slice(0, 80);
    const email = String(b.email || '').trim().toLowerCase();
    const senha = String(b.senha || '');
    if (nome.length < 2 || !emailOk(email)) throw J.erro(400, 'Preencha nome e e-mail válidos.');
    if (senha.length < 6 || senha.length > 200) throw J.erro(400, 'Senha com mínimo 6 caracteres!');
    const lim = await limitar(`cad:${ipDe(req, context)}`, 20, 3600);
    await lim.falhou();
    const id = randomUUID();
    const reserva = await store().setJSON(emailKey(email), { id }, { onlyIfNew: true });
    if (!reserva.modified) throw J.erro(409, 'E-mail já cadastrado!');
    try {
      await store().setJSON(userKey(id), { id, nome, email, senha: await hashSenha(senha), comercio: null, jogo: J.jogoVazio(), criadoEm: Date.now() });
    } catch (e) { await store().delete(emailKey(email)); throw e; }
    return json({ ok: true }, 201);
  }

  if (rota === '/login' && m === 'POST') {
    const b = await corpo(req);
    const email = String(b.email || '').trim().toLowerCase();
    const senha = String(b.senha || '');
    const l1 = await limitar(`login:e:${email}`, 8, 900);
    const l2 = await limitar(`login:i:${ipDe(req, context)}`, 40, 900);
    const idx = emailOk(email) ? (await lerJSON(emailKey(email)))?.data : null;
    const u = idx ? (await lerJSON(userKey(idx.id)))?.data : null;
    const ok = u ? await conferirSenha(senha, u.senha) : (await conferirSenha(senha, 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(86) + '=='), false);
    if (!ok) { await l1.falhou(); await l2.falhou(); throw J.erro(401, 'E-mail ou senha incorretos!'); }
    await l1.limpar();
    return json({ usuario: visaoUsuario(u) }, 200, { 'set-cookie': cookie('gp_s', assinar({ uid: u.id, role: 'aluno' }, SESSAO_SEG), req, SESSAO_SEG) });
  }

  if (rota === '/logout' && m === 'POST') {
    const h = new Headers({ 'content-type': 'application/json' });
    h.append('set-cookie', cookie('gp_s', '', req, 0));
    h.append('set-cookie', cookie('gp_p', '', req, 0));
    return new Response('{"ok":true}', { status: 200, headers: h });
  }

  if (rota === '/me' && m === 'GET') return json({ usuario: visaoUsuario(await usuarioLogado(req)) });

  // ── Comércio ──
  if (rota === '/comercio/criar' && m === 'POST') {
    const u = await usuarioLogado(req);
    const novo = J.comercioNovo(await corpo(req));
    const r = await atualizar(userKey(u.id), x => ({ ...x, comercio: novo, jogo: J.jogoVazio() }));
    return json({ comercio: J.comercioPublico(r) });
  }

  if (rota === '/comercio' && m === 'PUT') {
    const u = await usuarioLogado(req);
    const b = await corpo(req);
    if (b.comercio === null) {
      const r = await atualizar(userKey(u.id), x => ({ ...x, comercio: null, jogo: J.jogoVazio() }));
      return json({ comercio: J.comercioPublico(r) });
    }
    if (!u.comercio) throw J.erro(409, 'Crie seu comércio primeiro.');
    const r = await atualizar(userKey(u.id), x => ({ ...x, comercio: J.aplicarAtualizacao(x.comercio, b.comercio) }));
    return json({ comercio: J.comercioPublico(r) });
  }

  if (rota === '/ranking' && m === 'GET') {
    await usuarioLogado(req);
    const lista = (await todosUsuarios()).filter(u => u.comercio).map(u => {
      const c = J.comercioPublico(u);
      return { id: u.id, nome: u.nome, comercioNome: c.nome, icone: c.icone, tipo: c.tipo, pontos: c.pontos, xp: c.xp,
        caixa: c.caixa, rodadaAtual: c.rodadaAtual, pontuacaoTotal: c.pontos + c.xp };
    }).sort((a, b) => b.pontuacaoTotal - a.pontuacaoTotal);
    return json({ ranking: lista });
  }

  // ── Rodadas ──
  if (rota === '/rodada' && m === 'GET') {
    const u = await usuarioLogado(req);
    if (!u.comercio) throw J.erro(409, 'Crie seu comércio primeiro.');
    const n = Number(url.searchParams.get('n'));
    J.validarRodada(u.jogo, n);
    let jogo = u.jogo;
    if (!jogo.inicios[n]) jogo = (await atualizar(userKey(u.id), x => { x.jogo.inicios[n] ??= Date.now(); return x; })).jogo;
    const registro = [];
    for (let i = 0; i < J.QUESTOES_POR_RODADA; i++) { const r = jogo.respostas[`${n}:${i}`]; if (r) registro.push({ acertou: r.acertou, pts: r.pts }); }
    return json({ rodada: n, questoes: J.QUESTOES[n].map(J.questaoPublica), registro, restante: J.restanteSeg(jogo, n), pontos: J.pontosTotais(jogo) });
  }

  if (rota === '/rodada/ajuda' && m === 'POST') {
    const u = await usuarioLogado(req);
    const b = await corpo(req);
    J.validarRodada(u.jogo, b.rodada);
    const q = J.QUESTOES[b.rodada]?.[b.idx];
    if (!q || !(q.nivel === 'dificil' && q.enigma)) throw J.erro(400, 'Esta questão não tem ajuda.');
    if (u.jogo.respostas[`${b.rodada}:${b.idx}`]) throw J.erro(409, 'Questão já respondida.');
    await atualizar(userKey(u.id), x => { x.jogo.ajudas[`${b.rodada}:${b.idx}`] = true; return x; });
    return json({ enigma: q.enigma });
  }

  if ((rota === '/rodada/responder' || rota === '/rodada/discursiva') && m === 'POST') {
    const u = await usuarioLogado(req);
    const b = await corpo(req);
    J.validarRodada(u.jogo, b.rodada);
    const q = J.QUESTOES[b.rodada]?.[b.idx];
    if (!q) throw J.erro(400, 'Questão inválida.');
    const chave = `${b.rodada}:${b.idx}`;
    if (b.rodada <= J.rodadasBase(u.jogo) || u.jogo.respostas[chave]) throw J.erro(409, 'Questão já respondida.');
    const rest = J.restanteSeg(u.jogo, b.rodada);
    let res;
    if (rota === '/rodada/responder') {
      if (b.escolha === null) res = { acertou: false, pts: 0, correta: q.correta };           // tempo esgotado (qualquer tipo)
      else {
        if (q.tipo !== 'objetiva') throw J.erro(400, 'Questão discursiva.');
        if (!Number.isInteger(b.escolha) || b.escolha < 0 || b.escolha > 3) throw J.erro(400, 'Alternativa inválida.');
        const acertou = b.escolha === q.correta;
        res = { acertou, pts: acertou ? J.pontosObjetiva(q, b.rodada, !!u.jogo.ajudas[chave], rest) : 0, correta: q.correta };
      }
    } else {
      if (q.tipo !== 'discursiva') throw J.erro(400, 'Questão objetiva.');
      const texto = String(b.resposta || '').trim().slice(0, 500);
      if (texto.length < 20) throw J.erro(400, 'Escreva uma resposta mais completa (mínimo 20 caracteres).');
      const ia = await J.avaliarComIA(q, texto);
      const nota = ia ? ia.nota : J.avaliarLocalmente(texto, q.feedback);
      res = { acertou: nota >= 50, pts: J.pontosDiscursiva(q, nota, rest), nota, justificativa: ia ? ia.justificativa : 'Avaliação automática local.' };
    }
    const r = await atualizar(userKey(u.id), x => {
      if (x.jogo.respostas[chave]) throw J.erro(409, 'Questão já respondida.');
      x.jogo.respostas[chave] = { acertou: res.acertou, pts: res.pts };
      return x;
    });
    return json({ ...res, feedback: q.feedback, pontos: J.pontosTotais(r.jogo), concluida: J.concluidas(r.jogo) >= b.rodada });
  }

  // ── Professor ──
  if (rota === '/professor/login' && m === 'POST') {
    const esperado = process.env.PROFESSOR_PASSWORD;
    if (!esperado) throw J.erro(503, 'Acesso do professor não configurado no servidor.');
    const lim = await limitar(`prof:${ipDe(req, context)}`, 5, 900);
    const b = await corpo(req);
    if (!igual(b.senha ?? '', esperado)) { await lim.falhou(); throw J.erro(401, 'Senha incorreta.'); }
    await lim.limpar();
    return json({ ok: true }, 200, { 'set-cookie': cookie('gp_p', assinar({ role: 'professor' }, PROF_SEG), req, PROF_SEG) });
  }

  if (rota === '/professor/turma' && m === 'GET') {
    exigirProfessor(req);
    return json(J.estatisticasTurma(await todosUsuarios()));
  }

  throw J.erro(404, 'Rota não encontrada.');
}

export default async (req, context) => {
  try { return await rotear(req, context); }
  catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    return json({ erro: status === 500 && !/SESSION_SECRET/.test(e.message) ? 'Erro interno do servidor.' : e.message }, status);
  }
};

export const config = { path: '/api/*' };
