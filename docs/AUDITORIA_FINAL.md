# Auditoria final do SAAC — somente leitura e teste

- **Commit auditado:** `ec9b0b3` (`main`, igual ao `origin/main`), clonado do GitHub numa pasta temporária fora do projeto.
- **Data:** 14/12/2026. **Ambiente:** Windows 11, Node 24 (o CI usa Node 22), Ollama local com `llama3.2:3b` e `nomic-embed-text`.
- **Regras seguidas:** nenhum código alterado, nenhuma dependência instalada no projeto, nenhum commit. Todos os testes usaram bancos temporários (nunca o `saac.db` nem o `demo.db`), Ollama falso nos testes de IA e uma rodada curta com o Ollama real. Este arquivo é o único criado em `c:\saac_aps`, e não foi commitado.
- **Nada foi corrigido durante a auditoria.** A seção (e) listava o que corrigir; as correções aprovadas estão registradas na seção **"Estado após correções"**, no final deste arquivo.

---

## (a) Resumo

**Nota de prontidão: 8,5 / 10** para o que está commitado em `ec9b0b3`.

> **Atenção, vale 0 enquanto não for resolvido:** no seu diretório de trabalho (`c:\saac_aps`), `backend/routes/achados.js` tem uma alteração **não commitada** com um `s` solto na linha 58 (`...achado,s`). É um erro de sintaxe: o backend **não inicia**. O repositório no GitHub está correto (CI verde). Detalhes na seção (d), risco 1.

O que está sólido (tudo reproduzido, não só lido):

- Instalação do zero seguindo o README (local e Docker Compose), `seed` e `npm run demo` / `demo:start` funcionam e são idempotentes.
- `npm test`: **206/206 em 3 execuções seguidas**, sem teste instável. Cobertura: linhas 97,9 %, ramos 91,4 %, funções 98,1 %. CI do GitHub verde em `main` e na branch da sprint.
- Regras da Sprint V corretas em todos os limites testados: máquina de estados (16 pares), justificativa de 10 a 500 caracteres, SLA 15/30/60/90 em fronteiras de mês, ano bissexto e meia-noite de Fortaleza (02:59:59Z contra 03:00:00Z), risco, índice de conformidade (comparado com uma fórmula independente em 4 datas), progresso dos planos, exclusão em cascata, Memento e `409` por versão.
- Migração de bancos antigos (Sprint IV e pré-Sprint V) preserva os dados, e rodar a migração e o seed 3 vezes não altera o banco.
- Segurança: JWT (token forjado, expirado, `alg:none` e perfil adulterado são recusados), limites de taxa, CORS exato, cabeçalhos do helmet, sem vazamento de pilha ou caminho nas respostas.
- IA: Ollama desligado, modelo ausente, timeout, JSON malformado, entradas hostis e saídas com lei, artigo ou número inventado são tratados. Rodada real com o `llama3.2:3b`: 7/7.
- Navegador (Chromium, 7 telas, 2 perfis): **140/140** verificações, **0** erros de console, nenhuma janela inesperada, nenhum link quebrado, XSS armazenado neutralizado em órgão, achado, plano, auditoria e saída da IA.
- **O roteiro do vídeo, executado literalmente sobre o `demo.db`: 19/19 passos.** Todos os números que a documentação cita (5 achados na Prefeitura, 4 na Saúde, "5 de 12", 93 % de similaridade, 2 atrasados, 1 plano vencido) conferem.

Contagem de bugs confirmados no repositório: **0 críticos, 0 altos, 3 médios, 6 baixos** (9 no total), mais 1 problema local (o `s` solto) que não está no repositório.

---

## (b) Bugs confirmados (todos reproduzidos)

Esforço: P = até 1 h, M = 1 a 4 h, G = mais de 4 h.

### Severidade média

#### B1 — Desfazer devolve um achado ativo a um órgão já removido
- **Severidade / esforço:** Média / P.
- **Passos:**
  1. Admin cria os órgãos A e B.
  2. Cria dois achados em A e exclui um deles (exclusão lógica).
  3. Move o outro para B (`PUT /api/achados/:id` com `orgao_id` de B).
  4. `DELETE /api/orgaos/A`. A só tem achado excluído, então o órgão é removido logicamente e a resposta é `200 "Órgão removido..."`.
  5. `POST /api/achados/:id/desfazer` no achado movido.
- **Esperado:** recusar o desfazer com uma mensagem clara, como as outras recusas (`409`). O achado não pode voltar para um órgão que não existe mais.
- **Atual:** `200`. O achado volta, **ativo**, para o órgão removido. Ele continua na lista de achados com o nome do órgão removido e entra nos totais do dashboard. O órgão sumiu de `/api/orgaos`, do ranking e do detalhe (`404`), então o índice de conformidade desse achado deixa de contar para qualquer órgão.
- **Onde:** `backend/routes/achados.js:261-300` (a rota `desfazer`) e `:32-41` (`gravarEstado`). O `orgao_id` do snapshot é restaurado sem verificar se o órgão ainda existe e está ativo. A exclusão lógica está em `backend/routes/orgaos.js:112-140`.

#### B2 — Desempenho cai com milhares de achados, e uma requisição pesada trava a API inteira
- **Severidade / esforço:** Média (para uso real com volume; não afeta a demonstração) / G.
- **Passos:** banco temporário com 5.000 achados, 40 órgãos e 3.000 planos; medir as rotas.
- **Esperado:** listagens e exportação em tempo aceitável. O README cita "alguns milhares de achados" só para a busca por embeddings.
- **Atual** (pior caso medido):

  | Rota | Tempo |
  |---|---|
  | `GET /api/achados` 1ª página | 32 ms |
  | `GET /api/achados?pagina=500` | 1.419 ms |
  | `?ordem=risco` | 766 ms |
  | `?atrasados=1&ordem=risco` | 1.099 ms |
  | `GET /api/achados/exportar.csv` (2,2 MB) | 1.340 ms |
  | `GET /api/dashboard` | 435 ms |
  | 20 listagens `ordem=risco` em paralelo | **59 s no total** |
  | 20 dashboards em paralelo | 4,9 s |

  O `node:sqlite` é síncrono, então uma consulta lenta bloqueia o event loop: login e `/health` esperam na fila. O plano de consulta varre todas as linhas com subconsulta correlacionada e árvore temporária para ordenar.
- **Onde:** `backend/services/consultas.js:12` (`SQL_ACHADOS`, calculado para todas as linhas antes de filtrar e paginar) e `:46`.
- **Com os dados da demonstração (12 achados), tudo responde em poucos milissegundos.**

#### B3 — Dependências com vulnerabilidades conhecidas e Dependabot parado
- **Severidade / esforço:** Média (o npm classifica `body-parser` como alta; **não testei** se é explorável neste app) / P.
- **Passos:** `cd backend && npm audit`.
- **Esperado:** 0 vulnerabilidades.
- **Atual:** 2 vulnerabilidades.
  - `body-parser` 1.20.8: alta, GHSA-27r3-jxmh-p828, corrigida na 1.20.9.
  - `qs` 6.16.0: moderada, corrigida na 6.16.2.

  Os alertas do Dependabot (#1 e #2) estão abertos e os PRs **#26** (`body-parser`) e **#27** (`qs`) estão abertos desde 13/11/2026.
- **Onde:** `backend/package-lock.json`.

### Severidade baixa

#### B4 — A busca por texto não ignora acento nem caixa em letras acentuadas
- **Severidade / esforço:** Baixa / M.
- **Passos:** existindo o achado "Licitação sem documentação adequada" e outro com "SAÚDE" no título, chamar `GET /api/achados?q=licitacao`, `?q=LICITAÇÃO` e `?q=saúde`.
- **Esperado:** achar o registro nos três casos, porque o público é brasileiro e digita com e sem acento.
- **Atual:** `q=licitacao` e `q=LICITAÇÃO` devolvem `total=0` para "Licitação"; `q=saúde` não acha "SAÚDE". Só a caixa de letras ASCII é ignorada (limite do `LIKE` do SQLite).
- **Onde:** `backend/routes/achados.js:106`. O mesmo vale para a tela, que só repassa o termo.

#### B5 — A análise de padrões da IA agrupa por mês em UTC; o dashboard agrupa em Fortaleza
- **Severidade / esforço:** Baixa (só aparece na virada do mês, depois das 21h de Fortaleza) / P.
- **Passos:** achado com `criado_em = '2026-12-01 01:00:00'` (30/11 às 22h em Fortaleza); comparar `GET /api/dashboard` com `GET /api/ia/padroes`.
- **Esperado:** o mesmo mês nas duas telas (`2026-11`).
- **Atual:** o dashboard mostra `2026-11`; os padrões mostram `2026-12` (e o fato textual "o mês com mais achados é 2026-12").
- **Onde:** `backend/routes/ia.js:222` usa `strftime('%Y-%m', criado_em)`. O dashboard (`backend/services/consultas.js:137` e `:139`) usa `strftime('%Y-%m', criado_em, '-3 hours')`.

#### B6 — O tempo de resposta do login revela se o e-mail existe
- **Severidade / esforço:** Baixa (os limites de tentativa reduzem o abuso) / P.
- **Passos:** medir `POST /api/auth/login` com senha errada, para um e-mail cadastrado e para um inexistente.
- **Esperado:** tempos equivalentes.
- **Atual:** cerca de **230 ms** para e-mail existente (roda o `bcrypt`) contra cerca de **4 ms** para inexistente.
- **Onde:** `backend/routes/auth.js:88-94`. Quando o usuário não existe, a rota responde antes do `bcrypt.compare`.

#### B7 — Desfazer depois de excluir fisicamente o órgão antigo devolve `500` genérico
- **Severidade / esforço:** Baixa (a transação é revertida e os dados continuam íntegros) / P.
- **Passos:** órgãos A e B; achado em A; `PUT` movendo o achado para B; `DELETE /api/orgaos/A` (A não tem mais nenhum achado, então é **exclusão física**, `200`); `POST /api/achados/:id/desfazer`.
- **Esperado:** `409` com mensagem explicando que o órgão original não existe mais (a mesma correção do B1 resolve os dois).
- **Atual:** `500 "Erro interno ao desfazer a edição."`, por `FOREIGN KEY constraint failed` em `gravarEstado`.
- **Onde:** `backend/routes/achados.js:32-41` e `:286`.

#### B8 — `/api/health` informa versão diferente da do `package.json`
- **Severidade / esforço:** Baixa (cosmético) / P.
- **Atual:** `GET /api/health` devolve `"versao": "1.1.0"`; `backend/package.json` diz `1.0.0`.
- **Onde:** `backend/server.js:54`.

#### B9 — O banner de inicialização não lista as rotas de planos e de ranking
- **Severidade / esforço:** Baixa (cosmético) / P.
- **Atual:** ao subir, o servidor imprime órgãos, achados, dashboard e IA, mas não `/api/achados/:id/planos`, `/api/planos/:id`, `/api/orgaos/ranking` nem `/api/orgaos/:id/detalhe`, `/api/ia/prazo-plano`.
- **Onde:** `backend/server.js:63-69`.

### Problema local (não é bug do repositório)

#### L1 — `s` solto em `backend/routes/achados.js`, linha 58, no seu diretório de trabalho
- **Severidade / esforço:** Alta para a gravação (impede o backend de iniciar) / P.
- **Passos:** `git diff backend/routes/achados.js` e `node --check backend/routes/achados.js`.
- **Atual:** `-    ...achado,` / `+    ...achado,s`. O `node --check` falha com `SyntaxError: Unexpected identifier 'transicoes_permitidas'`. É o único arquivo modificado; o commit `ec9b0b3` está correto.
- **Correção:** apagar o `s` ou rodar `git checkout backend/routes/achados.js`. **Não mexi**, porque a regra desta etapa era somente leitura.

---

## Suspeitas e observações sem prova de defeito

Não reproduzi como bug, ou são decisões de projeto. Estão aqui para você decidir.

1. **Nomes de órgão duplicados são aceitos** (`POST /api/orgaos` com o mesmo nome devolve `201`). Isso pode confundir o ranking. O README não promete unicidade.
2. **O CSV acrescenta apóstrofo antes de títulos que começam com `=`, `+`, `-` ou `@`.** É a neutralização de injeção de fórmula, intencional, mas altera o conteúdo exportado.
3. **`limite` acima de 100 é cortado em silêncio para 100** em `GET /api/achados`, sem aviso.
4. **`PUT` com o mesmo status e uma justificativa de 5.000 caracteres devolve `200`** (a justificativa é ignorada, não validada).
5. **O `seed` cria o admin conhecido `admin@saac.demo` / `admin123`** em qualquer banco onde rodar. Está documentado no README, mas num ambiente real seria uma credencial pública.
6. **Segredo de exemplo no histórico do git:** o primeiro commit (`2c83c7c`) trouxe um `JWT_SECRET` de exemplo publicado em `backend/.env.example`. O servidor de hoje se recusa a iniciar com esse valor e com o valor do `docker-compose`. Se alguma instância já esteve no ar com o segredo antigo, tokens poderiam ser forjados; **não tenho como saber** se isso aconteceu. Fora isso, a varredura do histórico (52 commits) não achou `.env`, banco, chave ou token versionado.
7. **Tabela de achados em 375 px:** a coluna "Ações" fica fora da tela e só aparece rolando a tabela na horizontal (o CSS usa `overflow-x: auto`), sem nenhum indício visual de que rola. Não há rolagem horizontal da página inteira em nenhuma das 7 telas, a 375 px e a 768 px.
8. **Resultado da IA real varia.** Na minha rodada o `llama3.2:3b` devolveu severidade válida, prazo dentro do SLA e nenhuma saída com lei, artigo ou valor. Com o Ollama falso, quando o modelo devolve texto fora do formato, a tela mostra o erro e o formulário segue funcionando. Não dá para garantir o mesmo comportamento do modelo real em todas as chamadas.

**Não testei:** Firefox e Safari (só Chromium), leitores de tela e acessibilidade, o PDF gerado pela impressão do relatório (só que o botão chama `window.print`), HTTPS ou proxy reverso, mais de uma instância da API, zoom do navegador em 110–125 % (usado na gravação), nem as regras do GitHub além de milestone, issues, PRs e CI.

---

## (c) Divergências de documentação

A documentação está bem alinhada com o sistema. Não achei divergência que invalide a entrega. Itens menores:

| # | Onde | Divergência | Ação sugerida |
|---|---|---|---|
| D1 | README §13 (limitações) | Só cita "alguns milhares" para a busca por embeddings. Não diz que listagem por risco, exportação e dashboard ficam lentos com milhares de achados (B2). | Acrescentar uma linha. |
| D2 | README §9 (DELETE órgão) | Diz `409` se tiver achados ativos, mas não explica que o órgão é **removido logicamente** quando só restam achados excluídos (e **fisicamente** quando não há nenhum). O roteiro do vídeo usa esse comportamento (§4.4.2). | Acrescentar uma frase. |
| D3 | `/api/health` | `1.1.0` contra `1.0.0` do `package.json` (B8). | Alinhar um dos dois. |
| D4 | `docs/AUDITORIA.md` | Documento histórico de uma auditoria anterior: fala em 149 testes e 96,4 % de cobertura, enquanto hoje são 206 testes e 97,9 %. | Deixar claro no topo que é histórico (ou ignorar). |
| D5 | `docs/ENTREGA_SPRINT_V.md` | O texto do comentário do Classroom ainda não tem o link do vídeo. É pendência sua, esperada. | Colar o link depois de gravar. |
| D6 | README §7.2 | Manda `npm install`; o CI e esta auditoria usaram `npm ci`. Ambos funcionam. | Nenhuma, ou citar `npm ci`. |
| D7 | Repositório no GitHub | Sem descrição nem tópicos (cosmético). | Opcional. |

**Conferido e correto:**

- Os **30 endpoints** da tabela do README existem, com os métodos e caminhos citados.
- Todos os links relativos e imagens de README e `docs/` existem. Todas as referências `arquivo:linha` do `VIDEO_SPRINT_V.md` conferem (inclusive `tests/regras-achados.test.js` linha 36, F2.CA8).
- Os **5 diagramas Mermaid** (4 no README e 1 no `MODELO_RELACIONAL.md`) passam no validador oficial do Mermaid.
- O badge do CI aponta para o workflow certo, e o último run (`ec9b0b3`) está verde.
- O esquema do banco bate com `docs/MODELO_RELACIONAL.md`: as 8 tabelas, todas as colunas, as chaves estrangeiras, as 2 views e os 6 índices.
- **GitHub:** milestone 4 (Sprint V) com 10 issues, todas fechadas (#28 a #37); milestones das sprints anteriores sem issue aberta; PRs abertos apenas os 2 do Dependabot (#26 e #27).

---

## (d) Riscos para a demonstração e o vídeo

1. **O `s` solto em `achados.js` (L1).** Com ele, `npm run demo:start` falha na hora e o vídeo não grava. Antes de gravar: `git status` deve mostrar a árvore limpa e `node --check backend/routes/achados.js` deve passar.
2. **Ranking com um órgão novo em 1º lugar (vídeo §4.1, passo 5).** Ao ordenar por ranking logo depois de criar a "Secretaria Municipal de Educação", ela aparece em **1º com índice 100 e 0 achados** (é a regra: sem achado abertos, nota máxima). Isso pode gerar dúvida na gravação. Sugestão: dizer isso em voz alta ou ordenar o ranking antes de criar o órgão.
3. **Porta 3000 ocupada.** Se um backend antigo estiver rodando, `demo:start` não sobe, ou o frontend fala com o servidor errado (que usaria o `saac.db`). O roteiro já avisa para parar qualquer backend antes.
4. **IA ao vivo.**
   - A 1ª chamada ao modelo é a lenta: a sugestão de severidade levou 11,6 s numa chamada "fria"; a recomendação, 2,5 s depois de aquecida.
   - Aquecer o modelo antes de gravar, como o roteiro manda.
   - Se o modelo devolver um formato inválido, a tela mostra o erro e o formulário segue; é seguro, mas aparece na gravação.
5. **`npm test` ao vivo (4:15).** Leva cerca de 17 a 20 s nesta máquina. O texto do roteiro fala "206 testes"; se os testes mudarem, o número muda.
6. **Se o professor abrir a aba de segurança do GitHub ou rodar `npm audit`**, vai ver as 2 vulnerabilidades (B3) e os 2 PRs do Dependabot abertos. Resolver antes é rápido (item 2 da lista abaixo).
7. **Datas relativas à data de hoje.** O `demo.db` é recriado com datas relativas, então os números (2 atrasados, 1 plano vencido, 18 % de resolução) se mantêm em outros dias. Mesmo assim, recrie o `demo.db` (`npm run demo`) perto da hora de gravar.
8. **Zoom de 110–125 % não foi testado.** A 1280 px o layout está bom; a 125 % o viewport efetivo fica perto de 1024 px. Vale conferir a tela de achados antes de gravar.

---

## (e) O que corrigir primeiro (priorizado, aguardando sua aprovação)

| Prioridade | Item | Esforço |
|---|---|---|
| 1 | **L1:** remover o `s` solto da linha 58 de `backend/routes/achados.js` (`git checkout backend/routes/achados.js`) e confirmar com `node --check` e `npm test`. Obrigatório antes de gravar. | P |
| 2 | **B3:** integrar os PRs do Dependabot #26 (`body-parser` 1.20.9) e #27 (`qs` 6.16.2), com `npm test` e CI verde. Zera o `npm audit`. | P |
| 3 | **B1 + B7:** no `desfazer`, verificar se o órgão do snapshot ainda existe e está ativo; se não, responder `409` com mensagem clara. Um teste de regressão para cada caso. | P |
| 4 | **B5:** usar `'-3 hours'` em `routes/ia.js:222`, igual ao dashboard, com teste na virada do mês. | P |
| 5 | **B4:** busca sem acento e sem diferença de caixa (coluna normalizada ou função de comparação). Teste com "licitacao", "LICITAÇÃO", "saúde". | M |
| 6 | **B6:** rodar um `bcrypt.compare` contra um hash falso quando o e-mail não existe, para igualar o tempo. | P |
| 7 | **D1 e D2:** duas linhas no README (limitação de desempenho; exclusão lógica ou física do órgão). | P |
| 8 | **B8 e B9:** alinhar a versão do `/health` ao `package.json` e completar o banner de rotas. | P |
| 9 | **B2:** desempenho com volume. Calcular risco e atraso só para a página pedida, ou materializar colunas com índice; e mover a consulta pesada para fora do event loop, ou limitar o tamanho da exportação. Só vale a pena se o sistema for usado com milhares de achados. | G |

---

## Anexo — o que foi executado

| Área | Resultado |
|---|---|
| Instalação do zero (README), local e Docker Compose, `seed` ×2, `npm run demo` ×2, `demo:start` | Funciona e é idempotente |
| `npm test` ×3 | 206/206 em todas; sem teste instável |
| Cobertura | linhas 97,88 %, ramos 91,43 %, funções 98,11 % |
| Rotas (válidas, inválidas, tokens, admin × auditor, filtros, CSV) | 285/289; 2 divergências são a busca sem acento (B4); as outras 2 (contagem de linhas do CSV) eram erro do meu script, que contava linhas de descrições com quebra de linha. Reconferido com um leitor RFC 4180: o CSV está correto |
| Regras da Sprint V (estados, SLA, risco, índice, progresso, painel × SQL) | 231/232; a única divergência era erro do meu script (o primeiro `PUT` já tinha mudado a severidade). Refeito: 13/13 |
| Memento, cascata, `409` por versão, auditoria | 81/84; as 2 falhas reais são B1 e B7, e 1 era erro do meu script (data de plano no passado), refeito com 5/5 |
| Migração de dois esquemas antigos reais, mais 3 execuções e comparação de dumps | Sem diferença; `foreign_key_check` e `integrity_check` limpos |
| IA contra o Ollama falso (desligado, sem modelo, timeout, JSON ruim, hostil, filtros, limites, `ia_uso`) | 98/103; as 5 divergências eram erros do meu script, sem bug da aplicação |
| IA com o Ollama real | 7/7 |
| Segurança (JWT, limites de taxa, CORS, cabeçalhos, vazamentos, tempo) | 26/27; a divergência é B6 |
| Desempenho com 5.000 achados | B2 |
| Navegador (7 telas, admin e auditor, XSS, 375 px e 768 px, links) | 140/140, 0 erros de console |
| Roteiro do vídeo, passo a passo sobre o `demo.db` | 19/19 |
| Documentação (links, referências de linha, 30 endpoints, Mermaid, milestone, issues, PRs, CI) | Sem links quebrados; divergências na seção (c) |

Alguns testes meus falharam na primeira passada por premissas erradas do script (por exemplo: contar linhas de um CSV com descrição de várias linhas, opções de severidade, âncora de página). Revisei cada um antes de classificar; nenhum deles entrou como bug.

Os scripts de teste e os prints ficaram na pasta temporária da sessão, fora do projeto.

---

## Estado após correções

As correções foram feitas na branch `fix/auditoria-final`, **um commit por item**, cada uma com um teste que falha sem a correção e passa com ela (conferido removendo a correção e rodando o teste de novo). O texto acima descreve o sistema no commit `ec9b0b3`, no momento da auditoria; esta seção diz o que mudou depois.

| Item | Situação | Commit | Teste |
|---|---|---|---|
| **L1** `s` solto em `achados.js` (árvore local) | Resolvido por você antes das correções; a árvore estava limpa (`git status`) ao começar | — | — |
| **B3** Dependências vulneráveis | **Corrigido.** `body-parser` 1.20.9 e `qs` 6.16.3 (mesma atualização dos PRs #26 e #27, aplicada com `npm audit fix`, sem `--force`). `npm audit`: 0 vulnerabilidades. `docker compose build` e `npm run demo` continuam funcionando | `c6ec20e` | `dependencias.test.js` |
| **B1** Desfazer devolve achado ativo a órgão removido logicamente | **Corrigido.** O desfazer responde `409` ("o órgão deste estado foi removido. Edite o achado manualmente e escolha um órgão existente"), não restaura o achado e não consome o snapshot | `37f034b` | `desfazer-orgao.test.js` |
| **B7** Desfazer com órgão excluído fisicamente devolve `500` | **Corrigido** pela mesma verificação do B1 (agora `409`) | `37f034b` | `desfazer-orgao.test.js` |
| **B5** Padrões da IA contam o mês em UTC | **Corrigido.** Dashboard e padrões usam a mesma função (`mesFortalezaSql`, em `services/tempo.js`). Testado na virada 31/10 23:30 em Fortaleza (01/11 em UTC) | `8d52b5e` | `padroes-fuso.test.js` |
| **B4** Busca sem acento e sem diferença de caixa | **Corrigido** (só `achados` tem busca textual; órgãos e planos não têm). Função `normalizar_busca` registrada no SQLite, aplicada ao termo e a `titulo`/`descricao`. Em vez de uma coluna extra, que precisaria ser mantida em todos os caminhos de gravação (criar, editar, desfazer, seed), a normalização acontece na consulta, então vale também para os registros já existentes, sem migração. Testado com acento, cedilha, til, `%` e `_` literais, filtros, paginação e CSV | `0d51eb9` | `busca-acento.test.js` |
| **B6** Tempo do login revela o e-mail | **Corrigido.** E-mail inexistente também executa um `bcrypt.compare` (contra um hash aleatório). Medido: mediana de 119 ms (existente) contra 156 ms (inexistente), antes 230 ms contra 4 ms | `a59beee` | `login-tempo.test.js` |
| **B8** Versão do `/api/health` | **Corrigido.** Lê a versão do `package.json` | `3b718f3` | `health-versao.test.js` |
| **B9** Banner de inicialização incompleto | **Corrigido.** Texto em `services/banner.js`, com teste que sobe o servidor de verdade | `2860a6e` | `banner.test.js` |
| **D1, D2, D6** README | **Corrigidos** no commit de documentação desta etapa (limitações, exclusão lógica/física de órgão, requisito de Node) | commit de documentação | — |
| **B2** Desempenho com milhares de achados | **Limitação conhecida** (não alterado) | — | — |

Contagem final de testes: 228 passando (eram 206).

### Limitação conhecida: B2, desempenho com milhares de achados

Não mexi, de propósito:

- A pontuação de risco é regra de negócio calculada em SQL por subconsultas correlacionadas (`services/consultas.js`, `SQL_ACHADOS`): para cada achado, conta os outros achados abertos do mesmo órgão. Trocar isso por funções de janela, colunas materializadas ou cache muda o plano de execução de todas as listagens, do dashboard, do CSV e do ranking, e a invalidação do cache seria nova fonte de erro. É uma mudança arriscada, que precisa de um desenho próprio, não de uma correção rápida.
- Os dados da demonstração (12 achados) respondem em poucos milissegundos, e o README já avisa que o sistema usa SQLite em arquivo único e uma instância.
- Medições (as da auditoria, com 5.000 achados distribuídos em 40 órgãos): última página 1,4 s, `ordem=risco` 0,8 s, CSV 1,3 s, dashboard 0,4 s. Medição nova, **pior caso**: com os 5.000 achados abertos **no mesmo órgão**, a primeira página da listagem leva cerca de **8 s**, porque o custo da conta de risco cresce com o quadrado do número de achados abertos de um órgão.
- Consequência: o `node:sqlite` é síncrono, então uma consulta lenta atrasa todas as outras requisições (inclusive login e `/api/health`).
- **Caminho sugerido, se o volume crescer:** calcular o risco só para a página pedida e guardar a contagem de achados abertos por órgão em uma tabela mantida pelos próprios gravadores, com testes que comparem com a conta atual; e limitar o tamanho da exportação.
- A busca sem acento (B4) acrescenta cerca de 100 ms com 5.000 achados, o que não muda esse quadro.

### Observações sobre como cada correção foi feita

- **Mensagem do desfazer (B1/B7):** o texto sugerido falava em "restaurar o órgão", mas o sistema não tem restauração de órgão; a mensagem diz para editar o achado manualmente e escolher um órgão existente.
- **Node mínimo:** `db.function` (usada pela busca sem acento) existe no Node 22.13 ou superior. Em versões 22.5 a 22.12 o sistema continua funcionando, e a busca volta a ser a comparação simples de antes (sem ignorar acento). O CI usa o Node 22 mais recente.
- **"3 bugs de gravidade média":** a auditoria tinha 3 itens médios: B1 (desfazer), B2 (desempenho) e B3 (dependências). B1 e B3 foram corrigidos junto com os itens 1 e 2 do pedido; B2 ficou como limitação conhecida, pelos motivos acima.
- **Suspeitas e observações** (nomes de órgão duplicados, apóstrofo no CSV, `limite` cortado em 100, admin do seed, segredo de exemplo no histórico, tabela a 375 px): não foram alteradas, por serem decisões de projeto ou sem defeito comprovado.
