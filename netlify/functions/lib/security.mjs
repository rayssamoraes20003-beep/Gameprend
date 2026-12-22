import { scrypt, randomBytes, createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { lerJSON, store } from './store.mjs';

const scryptAsync = promisify(scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export async function hashSenha(senha) {
  const salt = randomBytes(16);
  const h = await scryptAsync(senha, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${h.toString('base64')}`;
}

export async function conferirSenha(senha, armazenado) {
  const [alg, n, r, p, salt, hash] = String(armazenado || '').split('$');
  if (alg !== 'scrypt') return false;
  const esperado = Buffer.from(hash, 'base64');
  const h = await scryptAsync(senha, Buffer.from(salt, 'base64'), esperado.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(h, esperado);
}

export function igual(a, b) {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
}

export const sha256 = s => createHash('sha256').update(String(s)).digest('hex');

function segredo() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    throw Object.assign(new Error('Servidor sem SESSION_SECRET configurado (mínimo 32 caracteres).'), { status: 500 });
  }
  return s;
}

const b64u = b => Buffer.from(b).toString('base64url');

export function assinar(payload, ttlSeg) {
  const corpo = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeg }));
  const sig = createHmac('sha256', segredo()).update(corpo).digest('base64url');
  return `${corpo}.${sig}`;
}

export function verificar(token) {
  if (!token || !token.includes('.')) return null;
  const [corpo, sig] = token.split('.');
  const esperado = createHmac('sha256', segredo()).update(corpo).digest('base64url');
  if (sig.length !== esperado.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return null;
  try {
    const p = JSON.parse(Buffer.from(corpo, 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
}

export function lerCookies(req) {
  const out = {};
  for (const par of (req.headers.get('cookie') || '').split(/;\s*/)) {
    const i = par.indexOf('=');
    if (i > 0) out[par.slice(0, i)] = decodeURIComponent(par.slice(i + 1));
  }
  return out;
}

export function cookie(nome, valor, req, maxAge) {
  const https = new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
  return `${nome}=${encodeURIComponent(valor)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${https ? '; Secure' : ''}`;
}

export function ipDe(req, context) {
  return req.headers.get('x-nf-client-connection-ip') || context?.ip || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'desconhecido';
}

/** Limita tentativas: lança 429 quando passa de `max` dentro de `janelaSeg`. */
export async function limitar(chave, max, janelaSeg) {
  const key = `rl:${sha256(chave)}`;
  const agora = Date.now();
  const cur = (await lerJSON(key))?.data;
  const reg = cur && cur.reset > agora ? cur : { n: 0, reset: agora + janelaSeg * 1000 };
  if (reg.n >= max) throw Object.assign(new Error('Muitas tentativas. Aguarde alguns minutos e tente de novo.'), { status: 429 });
  return {
    falhou: async () => { reg.n++; await store().setJSON(key, reg); },
    limpar: async () => { await store().delete(key); },
  };
}
