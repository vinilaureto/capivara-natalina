# Capivara Natalina

Jogo multiplayer de navegador: cada jogador é uma capivara e corre para pegar os panetones que caem na neve.

![Mapa nevado com árvore de Natal, duas capivaras de gorro e uma mensagem da Godvara, a capivara deus](docs/tela.png)

## Rodar na sua máquina

Você precisa do [Node.js](https://nodejs.org) 22.19 ou mais novo. Não precisa de conta na Cloudflare: o servidor e os bancos de dados rodam localmente.

```bash
npm install
cp .dev.vars.example .dev.vars   # senha local da tela /admin
npm run dev
```

Na primeira vez, confirme a criação da tabela do banco local. Depois abra <http://localhost:8787> em duas abas, com nomes diferentes, para jogar contra você.

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Sobe o jogo em <http://localhost:8787> e recarrega o servidor quando o código muda |
| `npm test` | Teste de ponta a ponta com jogadores de mentira (leva cerca de 1 minuto) |
| `npm run deploy` | Publica na Cloudflare; só para quem mantém o projeto ([guia](docs/PUBLICACAO.md)) |

## Como jogar

Ande com as setas ou WASD; no celular, arraste o dedo. O panetone comum vale 1 ponto e o de ouro, raro, vale 10. Enter abre o chat: a fala aparece como balão sobre a capivara e não fica salva.

O nome identifica a pontuação: quem volta com o mesmo nome continua de onde parou. Não há senha, então um nome que não esteja jogando pode ser usado por qualquer pessoa.

Chegue perto de outra capivara e aperte M (no celular, o botão Morder) para mordê-la: ela fica 1,2 segundo parada, tremendo, sem perder pontos. A mordida leva 15 segundos para recarregar, acertando ou não. Quem foi mordido fica protegido por 6 segundos depois de se soltar, e quem acabou de entrar, por 5; a capivara protegida fica um pouco transparente.

## Como funciona

O jogo roda em um [Worker](https://developers.cloudflare.com/workers/) da Cloudflare, sem framework e sem etapa de build no navegador. O servidor decide movimento, nascimento, coleta e mordida; o navegador simula a própria capivara com as mesmas regras, para o movimento responder na hora.

| Arquivo | O que tem |
| --- | --- |
| `public/shared.js` | Regras, mapa e física, usados pelo servidor e pelo navegador. Pontos, velocidade, mordida e tempo entre panetones ficam aqui |
| `public/game.js` | Rede, controles e desenho na tela |
| `public/art.js` | Toda a pixel art, desenhada por código |
| `src/index.js` | Worker e Durable Object `Sala`, onde a partida acontece |
| `src/admin.js`, `src/admin.html` | Tela `/admin` |
| `migrations/` | Tabela do D1 |
| `test/multiplayer.mjs` | Teste de ponta a ponta |

O placar oficial fica no SQLite do Durable Object `Sala`, e o D1 guarda uma cópia. Cada mudança entra numa fila salva e chega ao D1 em cerca de 2 segundos; se o D1 falhar, a sala tenta de novo a cada 30 segundos.

## Tela /admin

Em <http://localhost:8787/admin>. O usuário pode ser qualquer um; a senha é a do seu `.dev.vars`. Sem senha definida, a tela fica desativada. Ela permite:

- ver quem está conectado, com IP e localização aproximada (não são salvos: somem quando a pessoa sai);
- conferir se o placar já está salvo no D1;
- mandar uma mensagem como Godvara, a capivara deus, para quem está jogando;
- recarregar a página de quem está jogando. Cada um volta sozinho, com o mesmo nome e os mesmos pontos.

## Contribuir

Toda ajuda é bem-vinda: código, arte, ideias ou relatos de erro. Comece pelo [guia de contribuição](CONTRIBUTING.md) e siga o [código de conduta](CODE_OF_CONDUCT.md). Falhas de segurança têm um [caminho próprio](SECURITY.md), sem issue pública.

## Licença

Código e arte sob a [licença MIT](LICENSE). A fonte Pixelify Sans tem licença própria, a [SIL Open Font License 1.1](public/fonts/LICENSE.txt).
