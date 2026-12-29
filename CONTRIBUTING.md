# Como contribuir

Obrigado por querer ajudar as capivaras! Aqui tudo é em português: issues, pull requests, comentários e textos do jogo.

## Antes de começar

- **Achou um erro?** Abra uma issue com o passo a passo para repetir.
- **Tem uma ideia?** Para mudanças grandes, ou que mexam nas regras do jogo, abra uma issue antes de programar. Correções pequenas podem ir direto para o pull request.
- **Achou uma falha de segurança?** Não abra issue. Veja [SECURITY.md](SECURITY.md).

## Preparar o ambiente

1. Faça um fork e clone o seu fork. Se você é colaborador direto do repositório, [pode pular o fork](#colaboradores-diretos).
2. Siga "Rodar na sua máquina" no [README](README.md#rodar-na-sua-máquina). Não precisa de conta na Cloudflare.
3. Crie um branch: `git switch -c minha-mudanca`.

No Windows, use o [WSL](https://learn.microsoft.com/pt-br/windows/wsl/install): o teste depende de recursos do Linux e do macOS.

Os dados locais ficam em `.wrangler/`. Para zerar o placar local, pare o servidor e apague essa pasta.

### Colaboradores diretos

Quem foi convidado como colaborador tem permissão de escrita e pode abrir o pull request sem fork:

```bash
git clone git@github.com:vinilaureto/capivara-natalina.git
cd capivara-natalina
git switch -c minha-mudanca
# faça as mudanças e os commits
git push -u origin minha-mudanca
```

Depois, abra o pull request do seu branch para a `main`. O resto é igual para todo mundo: não envie direto para a `main`, e a mudança só entra com os testes passando e a aprovação de quem mantém o projeto.

Se o `git push` for recusado por falta de permissão, você ainda não é colaborador: use o fork.

## Onde mexer

| Quero mudar... | Arquivo |
| --- | --- |
| Pontos, velocidade, mapa, tempo entre panetones | `public/shared.js` |
| Desenhos | `public/art.js` |
| Controles, animação e mensagens na tela | `public/game.js` e `public/style.css` |
| Regras do servidor, conexões e placar | `src/index.js` |
| Tela `/admin` | `src/admin.js` e `src/admin.html` |

## Cuidados

- **O servidor decide.** Nunca confie no que o navegador manda: valide tudo em `src/index.js`.
- **Regras em um lugar só.** Física e regras ficam em `public/shared.js`. Se o servidor e o navegador calcularem diferente, as capivaras dão trancos.
- **A casinha fica.** Todo tema precisa ter a casinha com a porta que leva ao quarto e os nomes de quem está dentro. Veja [Mudar o tema do mapa](README.md#mudar-o-tema-do-mapa).
- **Não perca pontos.** Toda mudança no `placar` precisa chamar `queueSave()`, que leva os dados ao D1. Para mudar a tabela do D1, crie um arquivo novo em `migrations/` e lembre que a sala publicada já tem dados no formato atual.
- **Convivência de versões.** Logo depois de publicar, ainda há navegadores com o código antigo. Ao mudar as mensagens entre os dois lados, evite quebrar quem está jogando.
- **Privacidade.** IP e localização só aparecem no `/admin`. Não grave, não registre em log e não envie aos jogadores.
- **Texto de jogador é texto.** Use `textContent`, nunca `innerHTML`.
- **Poucas dependências.** O jogo não usa nenhuma no navegador nem no servidor. Converse em uma issue antes de adicionar.

## Estilo

Siga o que já está no arquivo: JavaScript puro com módulos, 2 espaços, aspas duplas e ponto e vírgula. Textos, comentários e commits em português; nos identificadores do código, siga os nomes que já existem por perto. Comentários explicam o porquê, não o óbvio.

## Enviar o pull request

1. Rode `npm test`. Ele usa a porta 8799 e um banco temporário, sem tocar no seu placar local.
2. Jogue com duas abas abertas. Se mudou algo visual, olhe também em uma tela de celular.
3. Se mudou o servidor, acrescente uma verificação em `test/multiplayer.mjs`.
4. Abra o pull request contando o que mudou e por quê, com uma captura de tela se for visual.

O teste roda sozinho em cada pull request. Aceitar uma mudança não a publica na hora: quem mantém o projeto faz isso à mão.

Ao contribuir, você concorda que seu trabalho seja distribuído sob a [licença MIT](LICENSE). Envie só código e arte que você fez ou que possa licenciar assim.
