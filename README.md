# Capivara Natalina

Jogo multiplayer de navegador: cada jogador é uma capivara e corre para pegar as Cocas Zero geladas que caem na areia. O tema muda com a época do ano; agora é verão.

![Mapa de areia com coqueiros, um guarda-sol gigante no centro, a casinha e capivaras de chapéu, uma delas nadando no mar](docs/tela.png)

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

Ande com as setas ou WASD; no celular, arraste o dedo. A Coca Zero vale 1 ponto e o drink de ouro, raro, vale 10. O líquido do drink muda de cor. No mar, a capivara nada, mas quem fica 5 segundos seguidos na água leva um beliscão do caranguejo: perde 1 ponto e fica 10 segundos sem andar. Se continuar na água, é beliscado de novo. Quem para na boia de flamingo sobe nela e fica a salvo. A porta da casinha leva a um quarto, onde também cai Coca, com menos frequência, quando há alguém dentro; para sair, desça pelo capacho. Enter abre o chat: a fala aparece como balão sobre a capivara e não fica salva.

O nome identifica a pontuação: quem volta com o mesmo nome continua de onde parou. Não há senha, então um nome que não esteja jogando pode ser usado por qualquer pessoa.

Chegue perto de outra capivara e aperte M (no celular, o botão Morder) para mordê-la: ela fica 1,2 segundo parada, tremendo, sem perder pontos. A mordida leva 15 segundos para recarregar, acertando ou não. Quem foi mordido fica protegido por 6 segundos depois de se soltar, e quem acabou de entrar, por 5; a capivara protegida fica um pouco transparente.

## Como funciona

O jogo roda em um [Worker](https://developers.cloudflare.com/workers/) da Cloudflare, sem framework e sem etapa de build no navegador. O servidor decide movimento, nascimento, coleta e mordida; o navegador simula a própria capivara com as mesmas regras, para o movimento responder na hora.

| Arquivo | O que tem |
| --- | --- |
| `public/shared.js` | Regras, mapa e física, usados pelo servidor e pelo navegador. Pontos, velocidade, mordida e tempo entre itens ficam aqui |
| `public/game.js` | Rede, controles e desenho na tela |
| `public/art.js` | Toda a pixel art, desenhada por código |
| `src/index.js` | Worker e Durable Object `Sala`, onde a partida acontece |
| `src/admin.js`, `src/admin.html` | Tela `/admin` |
| `migrations/` | Tabela do D1 |
| `test/multiplayer.mjs` | Teste de ponta a ponta |

O placar oficial fica no SQLite do Durable Object `Sala`, e o D1 guarda uma cópia. Cada mudança entra numa fila salva e chega ao D1 em cerca de 2 segundos; se o D1 falhar, a sala tenta de novo a cada 30 segundos.

## Lojinha

![Barraquinha com a Godvara no caixa, cores de colar e acessórios](docs/lojinha.png)

No fim da trilha da esquerda, um close da barraquinha abre sozinho. A cor do colar é grátis, e os acessórios custam pontos. O que se compra sai direto do placar; a coroa é paga com drinks de ouro. As roupas ficam na tabela `guarda_roupa`, no SQLite da `Sala`.

Para criar um acessório, acrescente em `SHOP_ITEMS` (`public/shared.js`) e desenhe as três vistas em `public/art.js`. Não renomeie os que já existem: o id fica salvo no guarda-roupa de quem comprou.

## Fotos na parede do quarto

Dentro da casinha, clique em uma moldura para pôr uma foto do seu computador. Todos os jogadores veem a foto, e qualquer pessoa dentro do quarto pode trocar ou tirar qualquer uma. O navegador corta e reduz a imagem antes de enviar, o que também apaga dados como a localização. As fotos ficam no SQLite da `Sala` (tabela `quadros`), sem cópia no D1.

## Mudar o tema do mapa

O lado de fora muda com a época: já foi Natal e agora é verão. A casinha é a parte fixa: **todo tema precisa ter uma casinha em um canto do mapa, com a porta que leva ao quarto e os nomes de quem está dentro em cima dela**. Ao trocar o tema:

- **Pode mudar:** o chão, os outros objetos, as cores e o desenho da casinha, e o canto em que ela fica.
- **Não mude:** o objeto `CABIN` precisa continuar em `OBSTACLES`, e as portas (`DOORS`) precisam continuar funcionando, em `public/shared.js`.
- **Mantenha o aviso de quem está dentro:** os nomes aparecem no telhado em verde, com uma casinha ao lado (`insideNames`, em `public/game.js`). O visual pode mudar, mas precisa continuar diferente do nome de quem só está escondido atrás da casinha.
- **No desenho:** a porta fica no centro da parede de baixo da casinha. Deixe livre o chão em frente a ela.

A porta é calculada a partir de `CABIN`, então ela acompanha a casinha se você mudar `x` e `y`. O `npm test` falha se a casinha sumir ou se a porta parar de funcionar.

O quarto é o mesmo em todos os temas, então não ponha nele enfeites de época. **O que cai do lado de fora é o que cai no quarto**, com os mesmos pontos e a mesma raridade: `spawnIn`, em `src/index.js`, serve às duas salas. Só a frequência muda: a cada 5 segundos fora (`SPAWN_MS`) e a cada 10 no quarto (`HOUSE_SPAWN_MS`), em `public/shared.js`. Se o tema trocar a Coca por outra coisa, ela vale nos dois lugares.

Os móveis ficam em `HOUSE_OBSTACLES`: os que têm `soft: true` não são sólidos, e a capivara pode se esconder atrás deles. O teste confere se todo item do quarto pode ser alcançado. A janela segue a hora do computador de cada jogador (`drawWindow`, em `public/art.js`), quem para na cadeira do computador senta para trabalhar, quem para na poltrona ao lado do cesto faz crochê, e clicar no gato, no cachorro, na calopsita ou no aquário faz eles falarem.

## Tela /admin

Em <http://localhost:8787/admin>. O usuário pode ser qualquer um; a senha é a do seu `.dev.vars`. Sem senha definida, a tela fica desativada. Ela permite:

- ver quem está conectado, com IP e localização aproximada (não são salvos: somem quando a pessoa sai);
- conferir se o placar já está salvo no D1;
- mandar uma mensagem como Godvara, a capivara deus, para quem está jogando;
- ocultar a pontuação: o placar some para os jogadores, mas os pontos continuam sendo salvos;
- fixar um aviso na parte de baixo da tela de todos, até você remover;
- ver as fotos da parede do quarto e tirar qualquer uma;
- recarregar a página de quem está jogando. Cada um volta sozinho, com o mesmo nome e os mesmos pontos.

## Contribuir

Toda ajuda é bem-vinda: código, arte, ideias ou relatos de erro. Comece pelo [guia de contribuição](CONTRIBUTING.md) e siga o [código de conduta](CODE_OF_CONDUCT.md). Falhas de segurança têm um [caminho próprio](SECURITY.md), sem issue pública.

## Licença

Código e arte sob a [licença MIT](LICENSE). A fonte Pixelify Sans tem licença própria, a [SIL Open Font License 1.1](public/fonts/LICENSE.txt).
