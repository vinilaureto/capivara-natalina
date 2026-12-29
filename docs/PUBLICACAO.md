# Publicação

Guia para quem mantém o projeto. A publicação é manual, feita da máquina de quem tem acesso à conta da Cloudflare. Para contribuir, você não precisa de nada daqui.

## Publicar uma versão

```bash
git switch main && git pull
npm ci
npm test
npm run deploy   # atualiza as tabelas do D1 e depois publica
```

A sala reinicia na hora e os jogadores reconectam sozinhos. Se a mudança afeta o navegador, use "Atualizar a tela de todos" no `/admin` para que todos peguem a versão nova.

## Primeira publicação em uma conta

1. `npx wrangler login`
2. `npx wrangler d1 create capivara-natalina` (se ele oferecer para mexer na configuração, recuse).
3. Coloque o `database_id` mostrado em `wrangler.jsonc`. O que está no repositório é o do jogo oficial e só funciona na conta dele. Não é segredo.
4. `npm run deploy`
5. `npx wrangler secret put ADMIN_SENHA`, com uma senha forte e diferente da local.
6. Abra `/admin`. Isso acorda a sala, que copia para o D1 os pontos que já existiam. Quando aparecer "Placar todo salvo no D1", acabou.

## Cuidados com o placar

- Não renomeie nem apague a classe `Sala` e não mexa nas `migrations` já publicadas do `wrangler.jsonc`: o placar oficial está nela.
- Não edite um arquivo de `migrations/` que já foi publicado. Crie outro, com o próximo número.
- Para guardar um backup do D1: `npx wrangler d1 export DB --remote --output backup.sql`. O arquivo tem nomes de jogadores e já está no `.gitignore`.
