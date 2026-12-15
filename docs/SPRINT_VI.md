# Sprint VI — Funcionalidade de IA

## Sprint Goal

Entregar uma funcionalidade de **IA com modelos 100% locais** (Ollama, sem nenhum serviço online) que ajude o auditor a classificar e
registrar achados com **qualidade medida**, e uma funcionalidade de **negócio nova** — **Auditorias** — que agrupa os achados de um
trabalho de auditoria, controla o estado dele e calcula indicadores, com tela, API e banco de dados.

Princípio da sprint: **a IA interpreta, extrai ou redige; os números, as consultas e as regras vêm do código; toda saída da IA é
validada e nada é gravado sem revisão humana.** Arquitetura, segurança e limitações: [ia/ARQUITETURA_IA.md](ia/ARQUITETURA_IA.md).
Modelo de dados: [MODELO_RELACIONAL.md](MODELO_RELACIONAL.md) (`orgaos 1—N auditorias 1—N achados 1—N planos_acao`).

| Item | Entrega | Situação |
|------|---------|----------|
| N — Auditorias (negócio, obrigatório) | Telas, API, regras de estado, indicadores, relatório e CSV | Entregue |
| A — Classificador de severidade + avaliação (IA, obrigatório) | LLM puro (padrão) ou híbrido kNN + LLM por `IA_MODO_SEVERIDADE`, achados parecidos como apoio, benchmark medido, tela Qualidade da IA | Entregue |
| B — Importar relatório de auditoria (IA, desejável) | Extração com revisão humana | Entregue |
| C — Pergunte ao SAAC (extra) | Perguntas em linguagem natural com consultas prontas e fontes | Entregue |
| D — Resumo executivo da auditoria (extra) | Fatos do SQL + narrativa validada | Entregue |

---

## F1 — Auditorias (funcionalidade de negócio)

**User story:** Como **auditor**, quero **agrupar os achados de um trabalho de auditoria em uma auditoria com escopo, período,
responsável e estado**, para **acompanhar o andamento, concluir com critério e emitir o relatório do trabalho**.

**Critérios de aceite**

- **F1.CA1** — Criar auditoria com título, escopo, período (início ≤ fim), órgão e responsável; nasce **Planejada**; dados inválidos → 400.
- **F1.CA2** — Listar com filtros (órgão, responsável, estado, busca sem acento) e paginação; consultar o detalhe com indicadores.
- **F1.CA3** — Estados: Planejada → Em execução → Concluída; Planejada/Em execução → Cancelada (motivo de ao menos 10 caracteres). Transição inválida → 409.
- **F1.CA4** — Concluir exige ao menos 1 achado (ou justificativa de "sem achados" com 10+ caracteres) e **nenhum achado Crítico "Em aberto" sem plano de ação**.
- **F1.CA5** — Concluída e Cancelada congelam os dados; só o **administrador** reabre (volta a Em execução, com motivo); auditor recebe 403.
- **F1.CA6** — Vincular/desvincular achados do **mesmo órgão** (em lote atômico), um achado em uma só auditoria; auditoria encerrada não muda.
- **F1.CA7** — Indicadores por SQL: total, por severidade, % resolvidos, atrasados, risco médio e planos vencidos.
- **F1.CA8** — Relatório imprimível e CSV da auditoria (com neutralização de fórmulas).
- **F1.CA9** — Edição com controle de versão (409 em conflito); criação, edição, vínculo e mudança de estado ficam na trilha de auditoria.
- **F1.CA10** — Excluir (só administrador) desvincula os achados sem excluí-los; órgão com auditoria ativa não pode ser excluído.
- **F1.CA11** — Migração do banco da Sprint V preserva todos os dados; o seed cria 3 auditorias de demonstração.

## F2 — Classificador de severidade (modo llm ou híbrido) com avaliação medida (IA)

**User story:** Como **auditor**, quero **receber uma severidade sugerida com justificativa, confiança e achados parecidos como
evidência**, para **decidir mais rápido e com mais consistência, sabendo o quanto confiar na sugestão**.

**Critérios de aceite**

- **F2.CA1** — O LLM (Ollama) sugere a severidade em **saída estruturada** (JSON Schema); valor fora de Crítico/Alto/Médio/Baixo é recusado (502).
- **F2.CA2** — Os achados já classificados mais parecidos (kNN, K=5, embeddings `nomic-embed-text`) são mostrados com link como **apoio** ("achados parecidos (apoio)").
- **F2.CA3** — `IA_MODO_SEVERIDADE` (`llm` padrão | `hibrido`): no modo `llm` a severidade vem do LLM puro e os vizinhos não influenciam a decisão nem a confiança; no modo `hibrido` os vizinhos entram no prompt e **o código** calcula a confiança (concordam → alta; divergem → baixa com alerta; sem vizinhos/embeddings → média). Valor inválido impede o servidor de iniciar.
- **F2.CA4** — Justificativa que cite lei/artigo ou número ausente do texto é omitida (mesmo filtro das demais IAs).
- **F2.CA5** — O texto digitado e os achados-base vão delimitados como *dado*; tags hostis são removidas.
- **F2.CA6** — Cada uso é registrado em `ia_uso` (modo, concordância, tempos) sem guardar o texto digitado; limite por usuário; aviso "gerado por IA, revise".
- **F2.CA7** — **Avaliação medida**: `npm run ia:avaliar` roda *leave-one-out* sobre 48 achados rotulados (kNN, LLM e híbrido) e grava acurácia, matriz de confusão, erro ordinal, saídas inválidas e tempo por modelo; escolhe o modelo padrão (maior acurácia no modo configurado, `llm` por padrão; empate pelo menor tempo).
- **F2.CA8** — Tela **Qualidade da IA** (administrador): aceitação por tipo, tempos, modelo atual e último benchmark.
- **F2.CA9** — **Trava 100% local**: `OLLAMA_URL` fora de `localhost`, `127.0.0.1` e `host.docker.internal` impede o servidor de iniciar.
- **F2.CA10** — Ollama fora do ar ou sem embeddings: o cadastro continua; a IA degrada com mensagem clara.

## F3 — Importar relatório de auditoria (IA)

**User story:** Como **auditor**, quero **colar o texto de um relatório e receber candidatos a achado**, para **não digitar tudo à mão,
revisando cada um antes de gravar**.

- **F3.CA1** — A IA lê o texto em blocos e propõe candidatos (título, descrição, severidade sugerida, **trecho de origem**).
- **F3.CA2** — Cada candidato é validado em código: trecho de origem literal no relatório, números e leis só se existirem nele, tamanhos e severidade válidos; repetidos são removidos; os descartados aparecem com o motivo.
- **F3.CA3** — Possível duplicata de achado do mesmo órgão (embedding ≥ 0,90) é marcada com link.
- **F3.CA4** — **Nada é gravado na análise.** O auditor revisa, edita, desmarca e confirma; a gravação é uma transação (tudo ou nada), vinculada à auditoria, com origem "importado por IA".
- **F3.CA5** — Só quem fez a análise confirma; auditoria encerrada não recebe importação; texto de até 40.000 caracteres.

## F4 — Pergunte ao SAAC (extra)

**User story:** Como **auditor**, quero **perguntar em português sobre os dados do sistema**, para **obter números e listas confiáveis sem montar filtros**.

- **F4.CA1** — A IA só **escolhe até 3 ferramentas** de uma lista fixa (contar achados, atrasados, ranking de órgãos, índice do órgão, planos vencidos, achados por mês, resumo de auditoria, buscar semelhantes); não escreve SQL.
- **F4.CA2** — Parâmetros são validados (enums, inteiros, órgão/auditoria existentes); escolha inválida → nova tentativa com o motivo → roteador de palavras-chave → "não consegui responder com os dados do sistema".
- **F4.CA3** — A resposta só vale se citar fontes `[n]` que existem e só usar números dos fatos; senão entra um texto fixo com os fatos.
- **F4.CA4** — Mostra as **fontes** e a **consulta executada** de cada fato; pergunta fora do tema é recusada.
- **F4.CA5** — Ollama fora do ar: perguntas que o roteador entende ainda são respondidas (texto fixo); as demais retornam erro claro.
- **F4.CA6** — A pergunta **não é guardada** em `ia_uso`; limite por usuário.

## F5 — Resumo executivo da auditoria (extra)

- **F5.CA1** — Os fatos (visão geral, severidades, andamento, prazos, risco, crítico sem plano, maiores riscos) vêm de SQL e são numerados.
- **F5.CA2** — A IA redige até 4 frases citando `[n]`; a mesma validação do F4 reprova números inventados, citações inexistentes e leis.
- **F5.CA3** — Reprovada, ou com a IA fora do ar, a narrativa é o texto fixo montado em código (resposta 200); aparece na versão para impressão.

---

## Critério → teste automatizado

Todos os testes usam banco temporário em memória e o **servidor Ollama falso** (`tests/fake-ollama.js`); nenhum usa o Ollama real.

| Critério | Teste |
|----------|-------|
| F1.CA1, CA2 | `auditorias`: criar (nasce Planejada, versão 1), validações centrais, listar com filtros e paginação, responsáveis, detalhe 404/400 |
| F1.CA3, CA4 | `auditorias`: máquina de estados, transições inválidas → 409, cancelar exige justificativa, concluir (crítico sem plano bloqueia; com plano libera) |
| F1.CA5 | `auditorias`: estados finais congelam os dados; só o administrador reabre |
| F1.CA6 | `auditorias`: vincular (mesmo órgão, outra auditoria → 409, idempotente), lote atômico, desvincular, auditoria encerrada não muda |
| F1.CA7 | `auditorias`: indicadores calculados em SQL |
| F1.CA8 | `auditorias`: relatório e CSV com BOM, cabeçalho e neutralização de fórmulas |
| F1.CA9 | `auditorias`: editar com versão (409), linha do tempo e trilha |
| F1.CA10 | `auditorias`: excluir só admin e desvincula; órgão com auditoria ativa → 409 |
| F1.CA11 | `auditorias-migracao`, `seed` |
| F2.CA1, CA3, CA4, CA5, CA6 | `classificador`: validador da saída, híbrido concordante/divergente, confiança calculada pelo código, filtro de lei/número, injeção de prompt, uso registrado sem o texto |
| F2.CA2 | `classificador`: kNN (ordem, k, desempate), voto ponderado, achados parecidos com link |
| F2.CA3 (modos) | `classificador`: `modoSeveridade` (padrão, caixa, inválido recusado na inicialização), modo `llm` sem exemplos/confiança/alerta, mesmo caso no modo `hibrido`, `avaliacao-ia`: escolha por modo |
| F2.CA7 | `avaliacao-ia`: dataset (≥ 40, balanceado), métricas, escolha do modelo, relatório Markdown, script `ia:avaliar` |
| F2.CA8 | `qualidade-ia`: permissão, zeros, taxas por tipo, último benchmark |
| F2.CA9 | `ia-local`: trava (hosts aceitos/recusados), recusa na inicialização (processo termina com código 1), em tempo de execução, sem redirecionamento, sem endereço externo no código |
| F2.CA10 | `classificador`: sem embeddings → confiança média; Ollama fora do ar → 503 |
| F3.CA1–CA3 | `importacao`: validação de candidatos, repetidos, duplicata marcada, bloco ilegível |
| F3.CA4, CA5 | `importacao`: analisar não grava, confirmar em transação, só quem analisou, auditoria encerrada → 409, injeção de prompt |
| F4.CA1, CA2 | `perguntas`: ferramentas só da lista, parâmetros inválidos, retentativa, roteador, "sem resposta" |
| F4.CA3 | `perguntas`: número inventado, `[n]` inexistente, lei ou texto sem citação → texto fixo |
| F4.CA4 | `perguntas`: fontes e consulta no retorno; fora de escopo recusado; injeção de prompt |
| F4.CA5, CA6 | `perguntas`: Ollama fora do ar, `ia_uso` sem o texto da pergunta, permissões e limite 429 |
| F5.CA1–CA3 | `relatorio-executivo`: fatos do SQL, narrativa válida, narrativa reprovada → texto fixo, Ollama fora do ar, 404/400/401/429 |

## Resultados medidos

Os números reais do benchmark (acurácia, tempo por modelo e matriz de confusão) estão em [ia/AVALIACAO.md](ia/AVALIACAO.md) e resumidos em
[ia/ARQUITETURA_IA.md](ia/ARQUITETURA_IA.md#6-resultados-medidos).
