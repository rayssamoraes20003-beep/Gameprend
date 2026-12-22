# GAMEPRENDE

Plataforma de Administração gamificada. Site estático (`public/`) + API em Netlify Functions (`netlify/functions/api.mjs`) com dados no Netlify Blobs.

> **Atenção:** esta versão tem backend. O "arrastar e soltar" do Netlify Drop **não executa Functions**.
> Faça o deploy por **Git (GitHub/GitLab) conectado ao Netlify** ou pelo **Netlify CLI** (`npx netlify deploy --prod`).

## Configuração (obrigatória) — Netlify › Site configuration › Environment variables

| Variável | Para quê |
|---|---|
| `SESSION_SECRET` | Assina os cookies de sessão. Texto aleatório com 32+ caracteres (ex.: `openssl rand -base64 48`). |
| `PROFESSOR_PASSWORD` | Senha do painel do professor (`/gameprende/professor.html`). |
| `ANTHROPIC_API_KEY` | *Opcional.* Corrige as questões discursivas com IA. Sem ela, usa a correção local por palavras-chave. |
| `ANTHROPIC_MODEL` | *Opcional.* Padrão: `claude-haiku-5-5`. |

Nunca coloque chaves em arquivos do projeto.

## Como funciona a segurança
- Senhas guardadas com hash (scrypt); sessão em cookie `HttpOnly` assinado; limite de tentativas de login.
- **Pontos, rodada, XP e caixa são calculados no servidor.** O navegador não consegue gravar valores arbitrários.
- Os gabaritos das 120 questões das rodadas ficam só no servidor (`netlify/functions/data/questoes.json`); a correção das discursivas também.
- Senha do professor só existe no servidor.
- Limite conhecido: as **Missões** e a **Simulação de Gestão** ainda trazem suas respostas no HTML. O servidor limita os ganhos ao teto de cada uma (e calcula a Gestão a partir das escolhas), mas um aluno curioso ainda consegue ver o gabarito dessas duas telas.

## Testar localmente
```bash
npm install
npm test                 # testes automáticos
node scripts/local.mjs   # http://localhost:8888 (dados em memória; senha do professor: professor-local)
# ou, com o Netlify CLI (usa Blobs de verdade):  npx netlify dev
```

## Migrar os dados do JSONBin antigo
Veja o cabeçalho de `scripts/migrar-jsonbin.mjs`. Depois **revogue a chave antiga** do JSONBin (ela esteve exposta no navegador).

## Estrutura
- `public/` – site (páginas em `public/gameprende/`). O visual não foi alterado.
- `netlify/functions/` – API, regras do jogo e dados das questões.
- `_arquivo/rodadas-nova-versao-nao-integrada.zip` – versão alternativa de `rodadas.html` (eventos dinâmicos) que vinha no projeto mas não estava integrada. Guardada, fora do site publicado.
