# HML · homologação do Nível de Serviço (v3.18.0)

Cópia do app em `hml/ns/` para validar a **repaginação da tela Painel** com dados reais e no celular de verdade,
**sem mexer no que está em produção**. Endereço: <https://wro1984.github.io/CO_Painel/hml/ns/>

## O que é igual e o que é separado

| | HML | Produção |
|---|---|---|
| Dados | lê o **mesmo `dados.json`** de produção (`../../dados.json`), só leitura | publicado pelo MAPI |
| Login | o mesmo do HUB (`co-hub-acesso`) ou a chave própria | idem |
| IndexedDB | `ns-painel-hml` e `co-painel-acesso-hml` | `ns-painel` e `co-painel-acesso` |
| localStorage | `ns-segmento-hml`, `ns-dica-arrastar-hml` | `ns-segmento`, `ns-dica-arrastar` |
| Service worker e cache | escopo `hml/ns/`, cache `ns-painel-hml-v3.18.0` | escopo raiz, cache `ns-painel-v*` |
| Tema (claro/escuro) | o do HUB: `localStorage` `co-tema` (`auto`/`claro`/`escuro`), lido, nunca gravado pelo app | idem |
| Ícone e manifest | próprios (`hml/ns/icons`, nome "Nível de Serviço · HML") | os da raiz |

Os dois apps ficam na mesma origem (`wro1984.github.io`): por isso os nomes acima **precisam** ser diferentes, senão o HML
apagaria ou sobrescreveria o estado do app em produção. Um teste (`ferramentas/hml_painel.test.js`) confere isso.

O HML **não muda** o formato do `dados.json`, a criptografia, o TXT, o MAPI nem o e-mail do NS. Os módulos de conta
(`parser.js`, `sistemas.js`, `frentes.js`, `consolidado.js`, `canais.js`, `manobra_ns.js`) são iguais aos de produção, fora o
número da versão (o mesmo teste confere). A tela nova está em `painel.js` (contas e desenho, sem DOM), `painel.css` e
`app.js` (dados, estado e eventos).

## Como colocar no HUB (feito no MAPI, sem código)

1. **Admin › HUB › Catálogo de apps › Novo app:** identificador `ns-painel-hml`, nome `Nível de Serviço · HML`,
   endereço `https://wro1984.github.io/CO_Painel/hml/ns/`, grupo à escolha. O ícone sai de `hml/ns/icons/icon-192.png`.
2. **Novo perfil** (ex.: "Homologação") com **dois apps**: o `Nível de Serviço · HML` **e o Nível de Serviço de produção
   (`ns-painel`)**. O segundo é obrigatório: o HML abre o `dados.json` de produção, e a chave de cada pessoa só vem embrulhada
   nele para quem tem o app `ns-painel` no perfil.
3. Colocar os testadores nesse perfil. Quem não está nele não vê o card do HML.

## Abrir dentro do MAPI (menu "HUB de Apps"), sem novo login
O HML tem o modo `?mapi` igual ao de produção (mesmas mensagens `co-painel:*`). No MAPI, o provedor `ns-painel-hml` (`hub_embed.py`) entrega os mesmos dados
do Nível de Serviço e o app abre num quadro na mesma tela, com a matrícula já logada. Só aparece para quem tem o card HML no perfil; o MAPI precisa estar
numa versão com esse provedor (reiniciar depois do merge no `mapi5`).

## Calendário e quem compartilhou
- O rótulo do período (ex.: "seg, 7/dez") abre um **calendário**: só os dias (ou semanas, ou meses) que têm dados ficam clicáveis, e não dá para navegar
  além do primeiro e do último dia do arquivo. Em "Só segundas", só as segundas.
- Na folha de compartilhar, a imagem leva **foto e nome** de quem compartilha, se a pessoa escolheu a foto no avatar do HUB (`co-perfil`, só neste aparelho; o app só usa
  se a matrícula for a de quem está logado). A caixa "Incluir meu nome e foto na imagem" deixa tirar.
- O eixo do NS começa em 60%, mas desce de 10 em 10 pontos quando algum NS (ou a meta) chega a menos de 5 pontos dele, para a barra nunca parecer zero.

## Como virar produção (depois do OK do Fabio)

1. Copiar `hml/ns/{index.html,app.js,painel.js,painel.css,cripto.js,sw.js,manifest.webmanifest}` para a raiz, e os módulos
   de conta (já iguais).
2. Voltar os nomes: `ns-painel`, `co-painel-acesso`, `ns-segmento`, `ns-dica-arrastar`, cache `ns-painel-v`,
   `fetch('dados.json')`, ícones `icons/` da raiz, `app: 'ns-painel'` no backup; tirar a etiqueta "HML" e o `· HML` do título.
3. Versão **3.18.0 nos 7 lugares** (+ `painel.js`), `painel.js` e `painel.css` no `CORE` do `sw.js`.
4. Atualizar o `CLAUDE.md` (modo claro, tela Painel, compartilhar) e o `LEIAME.md`; apagar `hml/ns` ou deixar para a próxima.
5. Merge na `main` só com o OK do Fabio: **todo push na `main` vai para o ar em cerca de 1 minuto**.

## Testes

```
node --test ferramentas/          # contas, textos e os guardas de isolamento do HML
```
Teste de tela (Playwright, 390 px, dados inventados) e o gerador de dados ficam fora do repositório; o PR leva os prints.
