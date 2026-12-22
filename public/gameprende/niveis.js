// ─────────────────────────────────────────────
//  niveis.js – GAMEPRENDE · Sistema de XP e Níveis
// ─────────────────────────────────────────────
const NIVEIS = [
  { id: 1, nome: 'Estagiário', min: 0,    icone: '🌱' },
  { id: 2, nome: 'Assistente', min: 200,  icone: '📋' },
  { id: 3, nome: 'Gerente',    min: 500,  icone: '📊' },
  { id: 4, nome: 'Diretor',    min: 1000, icone: '💼' },
  { id: 5, nome: 'CEO',        min: 2000, icone: '👑' }
];

function getNivel(xp) {
  xp = xp || 0;
  let atual = NIVEIS[0];
  for (const n of NIVEIS) {
    if (xp >= n.min) atual = n;
  }
  const idxAtual = NIVEIS.indexOf(atual);
  const proximo = NIVEIS[idxAtual + 1] || null;
  const faltam = proximo ? proximo.min - xp : 0;
  const inicioFaixa = atual.min;
  const fimFaixa = proximo ? proximo.min : atual.min + 1;
  const progresso = proximo ? Math.min(100, Math.round(((xp - inicioFaixa) / (fimFaixa - inicioFaixa)) * 100)) : 100;

  return {
    id: atual.id,
    nome: atual.nome,
    icone: atual.icone,
    xp,
    proximo: proximo ? proximo.nome : null,
    faltam,
    progresso
  };
}

// Renderiza um badge de nível em um elemento (opcional, para reaproveitar em várias páginas)
function renderBadgeNivel(elId, xp) {
  const el = document.getElementById(elId);
  if (!el) return;
  const n = getNivel(xp);
  el.textContent = n.icone + ' ' + n.nome;
}
