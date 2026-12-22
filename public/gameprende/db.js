// ─────────────────────────────────────────────
//  db.js  –  GAMEPRENDE · cliente da API
//  Todos os dados ficam no servidor (/api). O navegador guarda apenas uma cópia
//  de exibição em sessionStorage; quem autentica é o cookie HttpOnly da sessão.
// ─────────────────────────────────────────────
const DB = (() => {
  const CHAVE = 'usuarioLogado';

  async function api(metodo, rota, corpo) {
    let r;
    try {
      r = await fetch('/api' + rota, {
        method: metodo,
        credentials: 'same-origin',
        headers: corpo === undefined ? {} : { 'Content-Type': 'application/json' },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
      });
    } catch (e) { throw new Error('Sem conexão com o servidor. Tente novamente.'); }
    let d = {};
    try { d = await r.json(); } catch (e) {}
    if (!r.ok) {
      if (r.status === 401 && rota !== '/login' && rota !== '/professor/login' && !rota.startsWith('/professor')) {
        sessionStorage.removeItem(CHAVE);
        if (!location.pathname.endsWith('login.html')) location.href = 'login.html';
      }
      throw new Error(d.erro || 'Erro ao falar com o servidor.');
    }
    return d;
  }

  // ── Sessão (cópia local só para exibir; o servidor é a fonte da verdade) ──
  function guardar(user) { sessionStorage.setItem(CHAVE, JSON.stringify(user)); }

  function getUsuarioLogado() {
    return JSON.parse(sessionStorage.getItem(CHAVE) || 'null');
  }

  function atualizarComercioLocal(comercio) {
    const u = getUsuarioLogado();
    if (u) { u.comercio = comercio; guardar(u); }
  }

  // ── Usuários ──
  async function cadastrarUsuario(nome, email, senha) {
    await api('POST', '/cadastro', { nome, email, senha });
  }

  async function loginUsuario(email, senha) {
    const d = await api('POST', '/login', { email, senha });
    guardar(d.usuario);
    return d.usuario;
  }

  function logout() {
    sessionStorage.removeItem(CHAVE);
    try { fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', keepalive: true }); } catch (e) {}
  }

  // ── Comércio ──
  function getComercio() {
    const u = getUsuarioLogado();
    return u ? (u.comercio || null) : null;
  }

  // Cria (ou recria) o comércio do jogador. O servidor define pontos, XP e caixa iniciais.
  async function criarComercio(dados) {
    const d = await api('POST', '/comercio/criar', { nome: dados.nome, tipo: dados.tipo, descricao: dados.descricao });
    atualizarComercioLocal(d.comercio);
    return d.comercio;
  }

  // Salva progresso. O servidor valida tudo e devolve o comércio oficial, que
  // é copiado de volta para o objeto recebido (as telas continuam usando o mesmo objeto).
  async function salvarComercio(comercio) {
    if (!getUsuarioLogado()) throw new Error('Não autenticado');
    const d = await api('PUT', '/comercio', { comercio: comercio === null ? null : comercio });
    if (comercio && d.comercio) Object.assign(comercio, d.comercio);
    atualizarComercioLocal(d.comercio);
  }

  // ── Rodadas (correção feita no servidor) ──
  const carregarRodada = n => api('GET', '/rodada?n=' + encodeURIComponent(n));
  const pedirAjuda = (rodada, idx) => api('POST', '/rodada/ajuda', { rodada, idx });
  const responderObjetiva = (rodada, idx, escolha) => api('POST', '/rodada/responder', { rodada, idx, escolha });
  const responderDiscursiva = (rodada, idx, resposta) => api('POST', '/rodada/discursiva', { rodada, idx, resposta });

  // Depois de finalizar uma rodada, atualiza a cópia local com os pontos oficiais.
  async function sincronizar() {
    const d = await api('GET', '/me');
    guardar(d.usuario);
    return d.usuario;
  }

  // ── Ranking ──
  async function getRanking() {
    return (await api('GET', '/ranking')).ranking;
  }

  // ── Painel do Professor ──
  async function loginProfessor(senha) {
    await api('POST', '/professor/login', { senha });
  }

  async function getEstatisticasTurma() {
    const t = await api('GET', '/professor/turma');
    const comercios = t.comercios || [];
    const distribuicaoNiveis = {};
    NIVEIS.forEach(n => distribuicaoNiveis[n.nome] = 0);        // faixas vêm de niveis.js (fonte única)
    comercios.forEach(c => distribuicaoNiveis[getNivel(c.xp || 0).nome]++);

    const MATERIAS = ['contabilidade', 'marketing', 'matematica', 'sociologia'];
    const conclusaoMissoes = {};
    MATERIAS.forEach(m => conclusaoMissoes[m] = 0);
    comercios.forEach(c => (c.missoesCompletas || []).forEach(id => { if (conclusaoMissoes[id] !== undefined) conclusaoMissoes[id]++; }));

    const soma = comercios.reduce((a, c) => a + (c.rodadaAtual || 1), 0);
    return {
      totalAlunos: t.totalAlunos,
      totalComercios: comercios.length,
      distribuicaoNiveis,
      conclusaoMissoes,
      totalPossivelMissoes: comercios.length,
      mediaRodadas: comercios.length ? Math.round((soma / comercios.length) * 10) / 10 : 0,
      ranking: comercios.map(c => ({
        nome: c.nome, comercioNome: c.comercioNome, pontos: c.pontos, xp: c.xp, caixa: c.caixa,
        rodadaAtual: c.rodadaAtual, missoesFeitas: (c.missoesCompletas || []).length,
      })).sort((a, b) => (b.pontos + b.xp) - (a.pontos + a.xp)),
    };
  }

  return { getUsuarioLogado, getComercio, cadastrarUsuario, loginUsuario, logout, criarComercio, salvarComercio,
    carregarRodada, pedirAjuda, responderObjetiva, responderDiscursiva, sincronizar, getRanking, loginProfessor, getEstatisticasTurma };
})();

// Escapa texto vindo de usuários antes de usar em innerHTML (evita XSS).
function escapeHTML(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
