// Camada de armazenamento. Em produção usa Netlify Blobs; nos testes é trocada por uma memória.
import { getStore } from '@netlify/blobs';
import { randomBytes } from 'node:crypto';

let override = null;
export function usarStore(s) { override = s; }

export function store() {
  return override || getStore({ name: 'gameprende', consistency: 'strong' });
}

/** Store em memória com a mesma interface mínima (etag, onlyIfNew, onlyIfMatch). */
export function criarStoreMemoria() {
  const m = new Map();
  return {
    async get(key) { const v = m.get(key); return v ? JSON.parse(v.body) : null; },
    async getWithMetadata(key) { const v = m.get(key); return v ? { data: JSON.parse(v.body), etag: v.etag } : null; },
    async setJSON(key, obj, opts = {}) {
      const cur = m.get(key);
      if (opts.onlyIfNew && cur) return { modified: false };
      if (opts.onlyIfMatch !== undefined && (!cur || cur.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = randomBytes(6).toString('hex');
      m.set(key, { body: JSON.stringify(obj), etag });
      return { modified: true, etag };
    },
    async delete(key) { m.delete(key); },
    async list({ prefix = '' } = {}) {
      return { blobs: [...m.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) };
    },
  };
}

export async function lerJSON(key) {
  const r = await store().getWithMetadata(key, { type: 'json' });
  return r ? { data: r.data, etag: r.etag } : null;
}

/** Atualiza um registro com controle de concorrência (tenta de novo se outro processo gravou antes). */
export async function atualizar(key, fn, tentativas = 5) {
  for (let i = 0; i < tentativas; i++) {
    const cur = await lerJSON(key);
    if (!cur) return null;
    const novo = await fn(structuredClone(cur.data));
    const r = await store().setJSON(key, novo, { onlyIfMatch: cur.etag });
    if (r.modified) return novo;
  }
  throw Object.assign(new Error('Muitas gravações simultâneas. Tente novamente.'), { status: 409 });
}

export async function listarChaves(prefix) {
  const out = [];
  const s = store();
  const r = await s.list({ prefix });
  for (const b of r.blobs) out.push(b.key);
  return out;
}
