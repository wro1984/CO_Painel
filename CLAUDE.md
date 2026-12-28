# CO_Painel — Nível de Serviço · B2C Suporte

App web instalável no celular (PWA), com o NS 5 min do B2C Suporte por **Dia**, **Semana** e
**Mês**. Publicado pelo GitHub Pages em <https://wro1984.github.io/CO_Painel/> a partir da
branch `main`. **Todo push na `main` vai para o ar em cerca de 1 minuto**, para todos os usuários.

O nome exibido do app é **Nível de Serviço** (antes "NS Painel"). Repositório, `app:"co-painel"`, ids e caches
(`ns-painel-v*`, chave `ns-painel` no HUB) continuam com os nomes antigos: mudar quebra o acesso de todo mundo.

**Topo padrão dos apps** (igual no Problemas Sistêmicos e na URA): botão de voltar ao HUB (ícone de grade, `#bHub`) à
esquerda, botões do app à direita. No desktop o topo, o menu de baixo e o botão flutuante ficam na coluna de 760 px do conteúdo.

Leia este arquivo inteiro antes de mudar qualquer coisa.

## Como funciona (o essencial)

```
IPTBM (Oracle) ──► MAPI (servidor interno) ──► dados.json CRIPTOGRAFADO ──► este repo ──► app no celular
                   consulta SQL, aprovação     (commit automático do MAPI)              login: matrícula + chave
                   de acessos, criptografia
```

- O repositório e o site são **públicos**. Os números só existem aqui **criptografados**, no `dados.json`.
- Quem gera e publica o `dados.json` é o **MAPI** (repositório `wro1984/mapi5`, módulo `ns_painel.py`).
  Quem aprova e remove acessos também é o MAPI (Magic → NS Painel).
- O app baixa o `dados.json`, abre com a chave da pessoa (`cripto.js`), confere o TXT de dentro
  (`parser.js`) e desenha as telas (`app.js`).

## Regras que não podem ser quebradas

1. **Nunca editar, apagar ou "consertar" o `dados.json`.** Ele é sobrescrito pelo MAPI várias vezes
   por dia. Mudança manual some na próxima publicação ou quebra o app de todos.
2. **Nunca commitar dados abertos** (TXT, CSV, planilha, print com números, JSON decifrado).
   O histórico do git é público e guarda o arquivo mesmo depois de apagado. O `.gitignore` bloqueia
   `*.txt`; não remova essa regra. Para testar, use `ferramentas/dados_teste.py` (números inventados).
3. **Nunca commitar segredos**: chaves de acesso, tokens, senhas, o arquivo `acessos_local.json`.
4. **Não mudar o formato da criptografia sozinho.** `cripto.js` precisa continuar igual ao que o
   MAPI gera em `ns_painel.py` (e à referência `ferramentas/pacote.py`):
   - `dados.json`: `{app:"co-painel", v:1, kdf:{alg, iter}, acessos:{id:{salt,iv,ct}}, dados:{iv,ct}}`;
   - campo **opcional** `sistemas:{iv,ct}` (desde a v3.7.0): o TXT de problemas sistêmicos (mesmo
     formato do `sistemas.txt`), cifrado com a **mesma chave** de `dados` e um `iv` próprio. Sem o
     campo, o app não mostra o card de sistemas; erro só nesse campo nunca bloqueia o NS;
   - campo **opcional** `bases:{iv,ct}` (desde a v3.10.0): JSON da **atualização das bases** (`{v:1, coletado_em, segmentos:{B2C|COE:
     {estado:'ok'|'atencao', titulo, mensagem, bases:[{id, nome, ultimo, precisao:'hora'|'dia', atrasada}]}}}`), cifrado com a
     **mesma chave** de `dados` e um `iv` próprio. Só informa: **não muda nenhum número do NS**. A regra é do MAPI (`ns_bases.py`):
     o NS fecha o dia anterior, então só é atrasada a base há **mais de 1 dia sem atualizar**. O app só desenha: faixa
     **recolhida** acima dos cards (verde = atualizadas, amarela = alguma desatualizada), que abre ao tocar com a hora do último
     registro de cada base; com a faixa amarela, o NS e as chamadas do período mais recente ganham a etiqueta "base
     desatualizada". Fica só na memória (hora velha enganaria); erro aqui nunca bloqueia o NS;
   - campo **opcional** `manobra:{iv,ct}` (desde a v3.12.0): JSON da **divisão humano × robô da Manobra** (`{v:1, inicio, ate, corte_min, dias:[{d, h:[solicitações, atendidas, no_corte], r:[...]}]}`;
     `h` = humano, `r` = robô), cifrado com a **mesma chave** de `dados` e um `iv` próprio. Vem do MAPI (`ns_manobra.frentes_json`, lido direto
     da origem .242). Só informa: **não muda nenhum número do NS** nem o TXT. `frentes.js` lê, soma por período e **confere**: o humano daqui tem que
     bater com a linha da Manobra (`B2C_MANOBRA`) do TXT (volume, atendidas, no corte); se não bater, ou o formato for outro, o bloco não aparece.
     Só aparece no segmento `B2C_MANOBRA`; B2C e COE nunca o usam. Fica só na memória. Erro aqui nunca bloqueia o NS;
   - campo **opcional** `manobra_ns:{iv,ct}` (desde a v3.17.0): JSON da **manobra que entra no NS do C.O.** (`{v:1, inicio, ate, corte_min, dias:[{d, h:[qtd, até5], r:[qtd, até5]}]}`; `h` = humano, `r` = robô,
     por dia de finalização), cifrado com a **mesma chave** de `dados` e um `iv` próprio. Vem do MAPI (`ns_manobra_ns.geral_json`, view do analista no .242). **Muda o NS exibido do C.O. e do B2C** (ver abaixo),
     mas **não o TXT**: `manobra_ns.js` refaz o ajuste na memória (`rowsAtual()`). Sem o campo ou com formato desconhecido o app mostra o NS de antes. O campo fica guardado no aparelho (registro `manobra_ns`) e é apagado na saída;
   - campo **opcional** `rede_externa:{iv,ct}` (desde a v3.17.2): JSON do que a **rede externa** (skills `*_REDE_EXTERNA`) tem **dentro do NS** de cada dia (`{v:1, inicio, ate, corte_min, dias:[{d, co:[atendidas, até5], tel:[atendidas, até5]}]}`),
     cifrado com a **mesma chave** de `dados` e um `iv` próprio. Vem do MAPI (`ns_rede_externa.json_publicavel`, só publicado com `NS_PAINEL_REDE_EXTERNA=1`). Sem o campo o botão nem aparece e nada muda (ver "Rede externa no NS" abaixo);
   - campo **opcional** `hub:{acessos:{id_hub:{salt, iv, ct}}}` (desde a v3.8.0, login único): a chave dos dados embrulhada
     com a chave do **HUB dos apps** de quem tem o NS Painel no perfil. `id_hub` = SHA-256 de `"hub:" + MATRÍCULA`, `salt`
     = o do HUB. O app lê a credencial que o HUB guardou no IndexedDB `co-hub-acesso` (mesmo endereço) e **só lê**:
     nunca apaga nem copia (sair de todos os apps é no HUB). Sem acesso próprio, o app tenta essa credencial;
   - `id` = SHA-256 de `"co-painel:" + MATRÍCULA` (maiúscula, sem espaços);
   - chave da pessoa = PBKDF2-SHA256 (`kdf.iter` iterações) da chave normalizada; AES-GCM 256;
   - **normalização da chave** (`normCodigo`): tira acento, mantém só `A-Z a-z 0-9`, depois maiúscula.
     Tem que dar exatamente o mesmo resultado que `norm_codigo` no Python, senão ninguém entra.
   Se precisar mudar algo disso, a mudança tem que ser feita **junto** no MAPI.
5. **Não mudar o formato do TXT esperado** (`parser.js`) sem combinar com o MAPI: colunas
   `PERIODO, QUANTIDADE_DIAS, VOLUME, TOTAL_ATENDIDAS, ATE_5_MIN, NS_5_MIN, META_NS, STATUS_NS,
   TIPO_PERIODO, STATUS_PERIODO, ORDEM`, separadas por tabulação. `ORDEM` = tipo (1 mês, 2 semana,
   3 dia) + `AAAAMMDD`. O parser recusa o arquivo inteiro se uma regra falhar, e o app continua
   com os últimos dados válidos.
6. **Não carregar nada de fora**: sem CDNs, fontes externas, analytics ou chamadas a outros sites.
   O app funciona offline e os dados não podem sair do aparelho.

## HML (homologação) em `hml/ns/`

A repaginação da tela Painel (v3.18.0) está em **`hml/ns/`**, uma cópia isolada que lê o `dados.json` de produção, com IndexedDB,
localStorage, service worker e cache próprios (nomes `-hml`). **Nada em `hml/` toca o app em produção.** Leia `hml/LEIAME.md`:
como entra no HUB (perfil de teste com o app `ns-painel` **e** o card HML) e o passo a passo para virar produção. Regras 1 a 3
acima valem também aqui (nunca editar o `dados.json`, nunca commitar dados abertos, nunca commitar segredos).

## Onde mexer para cada tipo de ajuste

| Quero mudar… | Onde |
|---|---|
| Cores, tamanhos, espaçamentos | `<style>` no `index.html` (variáveis em `:root`, modo escuro em `@media (prefers-color-scheme: dark)`) |
| Ordem e conteúdo dos cards (KPIs) | `painelTipo()` em `app.js` |
| Gráficos | `chartNs()` e `chartVol()` em `app.js` (SVG feito à mão, sem biblioteca) |
| Quantos dias/semanas/meses aparecem | `LIMITE` em `app.js` |
| Tabela de períodos | final de `painelTipo()` em `app.js` |
| Mensagem de compartilhar (WhatsApp/Teams) | `conteudoMsg()`, `textoCompartilhar()`, `htmlTeams()`, `svgCompartilhar()` em `app.js` |
| Tela de login | `renderLogin()` em `app.js` |
| Card de problemas sistêmicos (matriz, lista, detalhe) | `sistemas.js` (dados: `sistemasDoPacote()` em `app.js`) |
| Bloco "Quem atendeu na Manobra" (humano × robô × total) e os rótulos "· humano" dos cartões da Manobra | `cardFrentes()` e `frentesPeriodo()` em `app.js`; leitura, soma e conferência em `frentes.js` (testes: `node --test ferramentas/frentes.test.js`); estilo `.frentes`/`.fr-*` no `index.html` |
| Rede externa dentro do NS (botão, conta, cartão "Rede externa") | `rede_externa.js` (conta, testes: `node --test ferramentas/rede_externa.test.js`); ligação em `rowsAtual()`, `cardRedeExterna()` e `trocarRedeExterna()` em `app.js` |
| Manobra dentro do NS do C.O. (conta, cobertura, cartão "NS com manobra") | `manobra_ns.js` (conta, testes: `node --test ferramentas/manobra_ns.test.js`); ligação em `rowsAtual()` e `cardNsManobra()` em `app.js`; consolidado em `consolidado.js` |
| Bloco "Atualização das bases" e a etiqueta "base desatualizada" | `cardBases()`, `basesDoPacote()` e `tagConsolida()` em `app.js`; estilo `.bases-card` e `.prov` no `index.html` |
| **Ordem, colunas ou regra dos dados que vêm do banco** | **não é aqui**: é a consulta `sql/ns_painel_nivel_servico.sql` no repositório do MAPI |
| **Quais bases aparecem, nomes, regra de atraso** | **não é aqui**: `ns_bases.py` e `sql/ns_painel_bases.sql` no MAPI |

## Antes de cada push

1. **Atualize a versão** em cinco lugares, com o mesmo número: `APP_VERSION` em `app.js`, `VERSION` em
   `sw.js`, `VERSAO` em `sistemas.js`, `VERSAO` em `frentes.js` e `VERSAO` em `consolidado.js` (com versões diferentes o card de sistemas, o da Manobra e a aba Consolidado não ligam; os testes de `frentes.js` e `consolidado.js` conferem). Sem isso o celular continua com a versão antiga em cache.
2. Arquivo novo que o app usa? Inclua em `CORE` no `sw.js` (senão não funciona offline).
3. Teste localmente (abaixo), no tamanho de celular (~390 px), em claro e escuro.
4. `git pull` antes do push: o MAPI faz commits frequentes no `dados.json`. Use merge, não force-push.

## Testar localmente, sem dados reais

```
pip install cryptography
python ferramentas/dados_teste.py --ate 2026-10-08 > teste.txt        # números inventados
python ferramentas/pacote.py montar --txt teste.txt --acesso TESTE:girassol \
    --estado acessos_local.json --saida dados.json          # + --sistemas <txt> para o card de sistemas
python -m http.server 8000                                             # abra http://localhost:8000
```

Entre com matrícula `TESTE` e chave `girassol`. **Depois do teste, desfaça o `dados.json` local**
(`git checkout dados.json`) — ele não pode ir para o repositório no lugar do publicado pelo MAPI.

Sem servidor (abrindo o `index.html` direto do disco) o app não busca dados nem entra no login.

## Estrutura

| Arquivo | Papel |
|---|---|
| `index.html` | estrutura, estilos (paleta da empresa) e navegação Painel / Dados / Histórico |
| `app.js` | estado, telas, gráficos, compartilhar, histórico, login e saída |
| `parser.js` | leitura e conferência do TXT (também roda no Node) |
| `sistemas.js` | card de problemas sistêmicos (matriz sistemas × períodos, lista e detalhe dos chamados) |
| `frentes.js` | Manobra: quem atendeu (humano, robô e total): leitura do campo `manobra`, soma por período e conferência com o TXT (também roda no Node) |
| `consolidado.js` | aba Consolidado: soma C.O. (B2C) + TEL (B2C_TEL) só na memória (também roda no Node; testes: `node --test ferramentas/consolidado.test.js`) |
| `cripto.js` | login, chave guardada no aparelho (CryptoKey não extraível) e abertura do `dados.json` |
| `sw.js` | cache para uso offline; `dados.json` sempre da rede quando houver |
| `manifest.webmanifest`, `icons/` | instalação no celular |
| `ferramentas/` | referência da criptografia e gerador de dados de teste |
| `dados.json` | **gerado pelo MAPI — não editar** |

## Login único (HUB dos apps)

O HUB fica em <https://wro1984.github.io/> (repositório `wro1984/wro1984.github.io`). Quem entrou no HUB neste aparelho
e tem o NS Painel no perfil abre o painel sem digitar a chave (`lerCredHub()` em `cripto.js`). O botão ⌂ no topo volta
para o HUB (escondido na visão do MAPI). A chave própria do painel continua valendo. Perfil sem o painel: aviso na tela de
entrada, sem apagar a credencial do HUB.

## Acesso das pessoas

Pedir, aprovar, remover e definir chaves é no MAPI (Comunicação → NS Painel, ou Comunicação → HUB dos apps para o login
único), não aqui.
Acesso removido: na publicação seguinte o app da pessoa apaga a chave e os dados do aparelho.

## Visão do MAPI (app dentro do MAPI, sem login)

Em Magic → NS Painel, o MAPI mostra o app num iframe com `?mapi` na URL. Nesse modo (`MODO_MAPI`
em `app.js`) o app **não pede login, não grava nada** (sem IndexedDB, sem chave, sem service worker)
e recebe o TXT do MAPI por `postMessage`:
- o app manda `{tipo: 'co-painel:pronto', versao}` para a janela pai;
- o MAPI responde `{tipo: 'co-painel:dados', texto, publicadoEm, origem}` (ou `{erro}`), e o app só
  aceita mensagem vinda da própria janela pai.
- na mesma mensagem o MAPI pode mandar o campo opcional `sistemas` (texto de problemas sistêmicos); o app só o mantém na memória.
Fora de um iframe, `?mapi` não muda nada: o login continua obrigatório. Não remova essas travas,
e não mude os nomes das mensagens sem mudar `static/js/ns_painel.js` no MAPI junto.

## Ponto de retorno

A branch `rollback-v3.6.0` guarda o app antes dos problemas sistêmicos (3.7.x). Para voltar: restaurar na `main`
os arquivos dessa branch (um commit novo, sem reescrever o histórico). O `dados.json` que traz o campo
`sistemas` continua válido na 3.6.0, que simplesmente o ignora.

## CO × TEL (desde a v3.13.0)

O MAPI publica a TEL/parceira como segmento próprio (`B2C_TEL`, a partir de 16/11/2026; o B2C é só o CO). No topo do B2C e da TEL, `cardCoTel()` em `app.js`
mostra **dois cards lado a lado (CO e TEL)** com o NS do período, a variação contra o período anterior e as atendidas, e a linha do **consolidado CO + TEL**
(no corte ÷ atendidas, somados). Tocar num card troca o segmento. O menu ganha o item **TEL** (`nomeSeg()`: `B2C_TEL` → "TEL", `B2C_MANOBRA` → "Manobra offline").
O quadro só aparece quando há a TEL no período (antes de 16/11 não há). Estilo `.cotel`/`.cons` no `index.html`.

## Abas C.O., TEL e Consolidado (desde a v3.14.0)

O menu de segmentos do topo tem **B2C · C.O. · TEL** (depois, se vierem no arquivo, Manobra offline e COE). **Atenção aos nomes**: a primeira aba, **exibida como "B2C"**,
é o segmento virtual interno `CONSOLIDADO` (C.O. + TEL); a aba **"C.O."** é o segmento `B2C` do arquivo (só o C.O.). O código, o `ns-segmento` guardado no aparelho, as bases
(`B2C`) e o MAPI continuam com os ids `B2C`/`B2C_TEL`; só o texto muda (`nomeSeg()`), e só quando existe o Consolidado (sem a TEL o menu continua com um B2C só, que é o do arquivo).
O texto "Consolidado" não aparece mais para o usuário. **O `CONSOLIDADO` é só do app**: `consolidado.js` monta o segmento virtual `CONSOLIDADO`
**na memória** (`rowsAtual()` em `app.js`) a partir de B2C + B2C_TEL; o MAPI **não** publica esse segmento e o TXT, o `dados.json` e o IndexedDB não mudam.

Regra (a mesma do consolidado do `cardCoTel`): NS = (no corte do C.O. + no corte da TEL) ÷ (atendidas do C.O. + atendidas da TEL).
- **Dia**: só existe a partir do **primeiro dia da TEL com chamadas** (16/11/2026). A consulta do MAPI traz uma linha por dia para cada segmento, com volume 0 ("SEM DADOS") nos dias em que a TEL ainda não existia: essas linhas **não** contam (v3.14.1; na v3.14.0 elas faziam o B2C mostrar só o C.O. nos dias anteriores). Depois do início, dia da TEL sem chamadas conta como zero.
- **Semana e mês**: soma dos **dias consolidados** do período. Se a TEL só cobre parte (mês em que ela começou), o período fica **incompleto**
  (`8/30`, asterisco, hachurado), como um mês aberto; passa a completo sozinho.
- **Meta**: a do C.O. Corte ou base do NS diferentes entre C.O. e TEL, ou só um dos dois no arquivo: `consolidar()` devolve `[]` e a aba some.
- Na aba Consolidado os cards **C.O. × TEL** mostram a parte de cada um **nos mesmos dias** do consolidado (`co`/`tel` na linha), e a linha
  "CO + TEL consolidado" nas abas C.O./TEL vem da linha consolidada (toque nela abre a aba Consolidado).
- Abre no **Consolidado** quem nunca escolheu um segmento; quem já escolheu continua no que escolheu. As bases e o aviso "base desatualizada" do Consolidado usam as do B2C.
- Histórico, importação e conferência de períodos fechados só enxergam o que veio no TXT (nunca o consolidado).
- Dados de teste com TEL: `python ferramentas/dados_teste.py --ate 2026-11-23 --tel-desde 2026-11-16 > teste.txt`.

## Cards da aba B2C: Acionamentos, recebidas por frente e Manobra Off (desde a v3.15.0)

Só na aba **B2C** (segmento `CONSOLIDADO`), logo abaixo dos 4 cartões e do filtro de dia da semana (`cardsB2C()` em `app.js`). Seguem o período escolhido (dia, semana, mês, ou a linha selecionada).
- **Acionamentos** = chamadas recebidas do CO + da TEL + **solicitações** da Manobra Off (humano + robô). Barra empilhada CO/TEL/Manobra. Conta pura em `FRT.acionamentos()` (`frentes.js`).
- **Chamadas recebidas por frente**: CO, TEL e CO + TEL, com a participação e a variação contra o período anterior (receber mais = vermelho, menos = verde, como nos outros cartões). Vêm de `co.volume`/`tel.volume` da linha consolidada: nada novo no TXT.
- **Manobra Off**: Manobras (solicitações), atendidas por humano (`h.at`) e por robô (`r.at`), com barra humano × robô. Vem do campo opcional `manobra` do `dados.json` (o mesmo de `frentes.js`), somado **só nos dias que o consolidado cobre** (`desde` na linha, `FRT.doPeriodo()`): mês em que a TEL começou no meio soma a Manobra só dos mesmos dias.
- Sem `manobra` no pacote, ou Manobra cobrindo só parte dos dias do período: o Acionamentos mostra "—" (não mistura dias com e sem Manobra) e o card da Manobra some (sem dado) ou avisa "X de Y dias" (parcial).
- Variação só com os dois períodos **completos** (como `varRecebidas`); período aberto mostra "—". Não muda nenhum número do NS.
- Teste: `node --test ferramentas/*.test.js` (`doPeriodo`, `acionamentos`, `desde`). Em tela: harness com iframe `?mapi` e TXT de `dados_teste.py --tel-desde` + JSON de manobra inventado.

## CO por canal: Voz, Vivo + e Chat (desde a v3.16.0)

Dentro do card "Chamadas recebidas por frente" (aba B2C), uma segunda fileira abre o **B2C (CO + TEL)** por canal: **Voz** (voz do CO + a TEL, que é voz), **Vivo +** (skills `_MM`) e **Chat** (Dani) — v3.16.1; antes (v3.16.0) era só o C.O. Se o campo não traz a TEL (`tvoz`/`tvivo`) ou ela não fecha com o volume da TEL, volta a abertura só do C.O. No PBI, "VOZ + VIVO +" é o canal `VOZ_GENESYS` (voz pela URA + skills `_MM` do Vivo+) e "CHAT" é o chat Dani.
- Vem do campo opcional **`canais`** do `dados.json` (cifrado com a mesma chave, `K.abrirCanais`; `{v:1, inicio, ate, dias:[{d, voz, vivo, chat}]}`), feito pelo MAPI (`ns_canais.py`). Lido por `canais.js` (puro). `ferramentas/pacote.py --canais` inclui o campo.
- **Só aparece se `voz + vivo + chat` for exatamente o volume do C.O. do período** (`doPeriodo().confere`, nos dias que o consolidado cobre). Dia faltando ou soma diferente: a abertura some e o resto do card fica. Não muda nenhum número do NS.
- Mesma regra no e-mail do MAPI (`ns_email.acionamentos_b2c`).

**v3.16.2 — cada frente no seu ramo:** a fileira vira três ramos, como no PBI: **CO por canal** (Voz, Vivo +, Chat), **TEL por canal** (Voz; Vivo + só se a TEL tiver mídia `VIVO +`) e **B2C por canal · CO + TEL** (Voz = voz do CO + TEL, Vivo + , Chat). Os ramos da TEL e do B2C só aparecem se a TEL fechar com o volume dela; senão fica só o ramo do CO. (A v3.16.1 tinha trocado o ramo do CO pela soma: não faça isso.)

## NS com manobra (desde a v3.17.0; regra do analista de 01/12/2026)

As manobras do Magic (**humano e robô**) entram no NS do **C.O.**, como no PBI: **NS geral** = (voz/chat até 5 min + manobras até 5 min) ÷ (voz/chat atendidas + manobras). É o NS da meta, das cores e da situação. Ao lado, só informativos:
**NS sem manobra** (o de antes) e **NS da manobra** (manobras até 5 min ÷ manobras). O **volume** (chamadas recebidas) **não muda**; a TEL e o COE não têm manobra; o **B2C (C.O. + TEL)** herda, porque `consolidado.js` soma o C.O. já ajustado.
- `manobra_ns.js` (puro, Node e navegador): `ler` (valida o campo), `somar` (só com o período inteiro dentro da janela do campo; dia sem registro dentro da janela = zero), `aplicar` (copia as linhas do C.O. com `total`/`ate`/`ns` somados e `man`/`sem`; **não altera as linhas de entrada**).
  Período que o campo não cobre inteiro (a manobra do último dia ainda não chegou) fica **com o NS de antes e `manSem = true`** (o cartão avisa); nunca se soma meia manobra. Período em aberto só precisa de manobra até o último dia do arquivo.
- No consolidado, `man` e `sem` só existem se **todos** os dias do período têm manobra; senão `manSem`.
- Cartão `cardNsManobra()` (C.O. e B2C, abaixo dos 4 cartões): NS geral · sem manobra · manobra, com a variação em p.p. só contra período que também tem manobra. O KPI do NS ganha "· com manobra" e as mensagens de compartilhar também.
- **A mesma conta existe no MAPI para o e-mail** (`ns_manobra_ns.ajustar_linhas`); os números de `ferramentas/manobra_ns.test.js` e de `tests/test_ns_manobra_ns.py` (MAPI) são idênticos. Mudou a regra aqui? Mude lá junto.
- Teste em tela: modo `?mapi` (iframe) com o TXT de `dados_teste.py --tel-desde` e o JSON da manobra inventado; `ferramentas/pacote.py --manobra-ns`.
- **Manobra offline igual ao BI (07/12/2026):** o campo `manobra` (quem atendeu) vem com `regra: 2` quando o MAPI usa a view do analista (humano + robô, dia de finalização; volume = atendidas = manobras finalizadas). Com `regra: 2`, `frentes.js` confere o **total** (humano + robô) com a linha da Manobra do TXT, os cartões da aba dizem "Manobras" (sem "· humano") e o Acionamentos soma as manobras finalizadas; sem `regra` (campo antigo) tudo continua como antes (confere só o humano, "solicitações"). Testes: `ferramentas/frentes.test.js`.

## B2C com histórico de volta (v3.17.1, 07/12/2026) — reverte parte da v3.14.1

A v3.14.1 fez o B2C (CONSOLIDADO) começar em 16/11 e a aba perdeu os 6 meses de Semana e Mês. Agora `consolidado.js` **mantém todo o histórico do C.O.**: antes do primeiro dia da TEL com chamadas (`desde`) o dia vale **só o C.O.** (TEL = zero),
marcado com `soCo`/`pre` (dia, semana ou mês inteiramente antes da TEL: `soCo`; o que atravessa o início: `pre` = dias só C.O.).
- Semana e mês **inteiros antes da TEL** vêm da **própria linha do C.O.** (o arquivo só traz 49 dias de DIA, mas 7 meses e 7 semanas); os que atravessam o início somam os dias.
- As partes `co` e `tel` (cards CO × TEL, Acionamentos, chamadas por frente, canais) continuam **só dos dias da TEL** (`diasTel`; `canais.js`/`frentes.js` comparam com `diasTel`). Período `soCo`: sem esses cards.
- Etiqueta no KPI do NS: "só C.O." ou "TEL desde dd/mm" (`tagTel()` em `app.js`). A manobra no NS (`man`/`sem`) vale também nos dias de antes da TEL (é do C.O.).
- O e-mail faz o mesmo (`ns_email.consolidar_b2c`: `INICIO_TEL`, `PRE_TEL`). Mudou aqui? Mude lá.

## Rede externa no NS (desde a v3.17.2; decisão de 28/12/2026)

O NS **sem** a rede externa é o que o botão **"Rede externa"** mostra por padrão (**desligado** = fora do NS). Ligado, o NS volta a incluí-la. A escolha fica no aparelho (`localStorage` `ns-rede-externa`); no modo `?mapi` (iframe) o padrão vale sempre.
- **Só NS e atendidas.** O **volume** (chamadas recebidas) **continua com a rede externa** (a view do volume não separa a skill): o cartão diz isso em linha fixa, e o KPI do NS ganha a etiqueta "sem rede externa", assim como as mensagens de compartilhar e a imagem. Volume: tratamento depois, com decisão do time.
- `rede_externa.js` (puro, Node e navegador): `ler`, `somar` (só com o período inteiro dentro da janela do campo; dia sem registro dentro da janela = zero), `aplicar` (copia as linhas do C.O. `B2C` e da TEL `B2C_TEL` subtraindo atendidas e atendidas no corte; **não altera as de entrada**), `comparar` (para o cartão: NS com e sem, peso). Período que o campo não cobre inteiro, ou cuja conta não fecha, fica com o NS de antes e `reSem = true`.
- Ordem em `rowsAtual()`: **rede externa → manobra → consolidado** (são somas). O consolidado (B2C) soma C.O. e TEL já sem a rede externa.
- **A mesma conta existe no MAPI** (`ns_rede_externa.calcular`); o e-mail do NS ainda **não** tem a mudança (fica para depois), nem o HML (`hml/ns/`).
- Teste em tela: `dados_teste.py --tel-desde` + JSON inventado + `ferramentas/pacote.py --rede-externa`. Dado inventado sempre: o repositório é público.
