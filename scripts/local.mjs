// Servidor local SEM precisar do Netlify CLI: arquivos de public/ + a API com dados em memória.
// Uso:  node scripts/local.mjs   →  http://localhost:8888
// Senha do professor local: "professor-local" (apenas para testes).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.SESSION_SECRET ??= 'desenvolvimento-local-'.padEnd(40, 'x');
process.env.PROFESSOR_PASSWORD ??= 'professor-local';
const { usarStore, criarStoreMemoria } = await import('../netlify/functions/lib/store.mjs');
usarStore(criarStoreMemoria());
const api = (await import('../netlify/functions/api.mjs')).default;

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const porta = Number(process.env.PORT || 8888);

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${porta}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await api(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) }), {});
    const h = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
    h['set-cookie'] = r.headers.getSetCookie();
    res.writeHead(r.status, h); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let p = decodeURIComponent(url.pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(raiz, p);
  if (!f.startsWith(raiz) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Não encontrado'); }
  res.writeHead(200, { 'content-type': tipos[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(porta, () => console.log(`GAMEPRENDE local em http://localhost:${porta}`));
