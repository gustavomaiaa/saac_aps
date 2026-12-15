# Arquitetura da IA do SAAC (Sprint VI)

A IA do SAAC roda **100% na máquina**, com modelos do [Ollama](https://ollama.com). Nenhum serviço online é chamado e nenhum dado sai do equipamento.
Este documento descreve os fluxos, as proteções, as limitações e os números medidos.

## 1. Princípios

1. **A IA interpreta, extrai ou redige; o código calcula.** Contagens, rankings, datas, índices e SQL são do código.
2. **Toda saída é validada em código**: esquema JSON, valores permitidos (enums), números e referências conferidos contra a fonte.
3. **Nada é gravado sem revisão humana.** A IA devolve sugestões; o auditor aceita, edita ou descarta.
4. **O texto do usuário é dado, não instrução**: vai delimitado (`<achado>`, `<texto>`, `<pergunta>`…), com as tags hostis removidas e a ordem de ignorar comandos dentro dele.
5. **Cada uso é registrado** em `ia_uso` (tipo, modelo, tempo, métricas em `detalhe`), com limite por usuário e aviso "gerado por IA, revise". O texto digitado **não** é guardado.
6. **Degradação segura**: com o Ollama fora do ar, o sistema continua funcionando; cada função tem um plano B determinístico ou uma mensagem clara.

## 2. Trava de IA 100% local

```mermaid
flowchart LR
    A[Servidor inicia - config.js] --> B{OLLAMA_URL em<br/>localhost, 127.0.0.1<br/>ou host.docker.internal?}
    B -- não --> C[Falha na inicialização<br/>com mensagem clara]
    B -- sim --> D[Servidor no ar]
    D --> E[services/ia.js: cada chamada<br/>valida de novo a URL]
    E --> F[fetch com redirect: error]
    F --> G[(Ollama local)]
```

- A validação usa `new URL()`: nomes parecidos (`localhost.evil.com`), credenciais na URL, protocolos estranhos e IPs externos são recusados (`services/iaLocal.js`).
- Redirecionamentos HTTP são **recusados** (um host local não pode redirecionar os dados para fora).
- Só `services/ia.js` faz chamadas de rede para a IA. Teste automatizado: `tests/ia-local.test.js` (inclui o servidor terminando com código 1 e a varredura do código-fonte).
- Variáveis: `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_EMBED_MODEL`, `OLLAMA_TIMEOUT_MS`, `OLLAMA_KEEP_ALIVE` (padrão 30m), `OLLAMA_NUM_CTX` (padrão 4096).
- **Saída estruturada**: as chamadas que esperam JSON enviam um *JSON Schema* no campo `format` do Ollama; mesmo assim o servidor valida o resultado.

## 3. Pipelines

### 3.1 Severidade: modo `llm` (padrão) e modo `hibrido`

A variável `IA_MODO_SEVERIDADE` (`llm` | `hibrido`, padrão **`llm`**; valor inválido impede o servidor de iniciar) escolhe o modo. **Decisão baseada no benchmark** (seção 6): o híbrido não superou o LLM puro, então o padrão é o LLM puro, e o kNN continua na tela como **apoio** ("achados parecidos (apoio)"), sem influenciar a decisão nem a confiança. O modo híbrido segue disponível por configuração e pelo benchmark.

```mermaid
flowchart TD
    T[Título + descrição digitados] --> E[Embedding nomic-embed-text]
    E --> K[kNN K=5 sobre achados já classificados]
    T --> P[Prompt: critérios de severidade<br/>modo hibrido: + vizinhos como exemplos delimitados]
    K -. só no modo hibrido .-> P
    P --> L[LLM com JSON Schema<br/>severidade, justificativa, confiança do modelo]
    L --> V[Validação: enum, justificativa sem lei/artigo/número novo]
    V --> M{IA_MODO_SEVERIDADE}
    M -- llm padrão --> S1[Severidade do LLM<br/>sem confiança calculada, sem alerta]
    M -- hibrido --> C{Código compara<br/>LLM x kNN}
    K -. voto ponderado .-> C
    C -- concordam --> A[Confiança ALTA]
    C -- divergem --> B[Confiança BAIXA + alerta]
    C -- sem vizinhos --> X[Confiança MÉDIA]
    K --> AP[Achados parecidos com link:<br/>apoio no modo llm, evidência no hibrido]
    S1 --> R[Sugestão + achados parecidos<br/>Aceitar ou Descartar]
    A --> R
    B --> R
    X --> R
    AP --> R
    R --> U[(ia_uso)]
```

A severidade final é sempre a do **LLM**. No modo `llm` os vizinhos só são exibidos. No modo `hibrido` o kNN fornece exemplos e a medida de concordância, e **quem decide a confiança é o código**: o modelo dizer "alta" não altera nada (há teste).
Os critérios de severidade estão em [CRITERIOS_SEVERIDADE.md](CRITERIOS_SEVERIDADE.md) e fazem parte do prompt nos dois modos.

### 3.2 Importar relatório (com revisão humana)

```mermaid
flowchart TD
    R[Texto do relatório - até 40.000 caracteres] --> D[Divide em blocos de ~2.000 caracteres por parágrafo]
    D --> L[LLM extrai candidatos por bloco - JSON Schema]
    L --> V{Validação em código}
    V -- trecho de origem não está literalmente no texto,<br/>número/lei ausentes do texto, tamanho, repetido --> X[Descartado com o motivo]
    V -- ok --> Q[Duplicata? embedding >= 0,90 no mesmo órgão]
    Q --> H[Tela de revisão: editar, desmarcar, ver o trecho de origem]
    H -- Confirmar --> T[(Transação: grava só os selecionados,<br/>vinculados à auditoria)]
    H -- Descartar tudo --> N[Nada gravado]
```

A análise **não grava nada**; só `POST /api/ia/importar/confirmar` grava, em transação, e apenas por quem fez a análise.

### 3.3 Pergunte ao SAAC (ferramentas com lista fixa)

```mermaid
flowchart TD
    Q[Pergunta - 5 a 300 caracteres] --> L1[LLM escolhe até 3 ferramentas da lista - JSON Schema]
    L1 --> V{Ferramenta existe?<br/>Parâmetros válidos?}
    V -- não --> L2[Segunda tentativa com o motivo]
    L2 --> V2{Válido?}
    V2 -- não --> RT[Roteador por palavras-chave]
    V -- sim --> X
    V2 -- sim --> X
    RT -- sem regra --> NR[Não consegui responder com os dados do sistema]
    RT -- regra --> X[Executa SQL fixo no código]
    L1 -- fora de escopo --> RE[Recusa]
    X --> F[Fatos numerados 1..n]
    F --> L3[LLM redige a resposta citando fatos]
    L3 --> VR{Cita só n existentes?<br/>Números só dos fatos? Sem lei?}
    VR -- sim --> OUT[Resposta + Fontes + consulta executada]
    VR -- não --> FX[Texto fixo com os fatos]
    FX --> OUT
```

Ferramentas: `contarAchados`, `listarAtrasados`, `topOrgaos`, `indiceOrgao`, `planosVencidos`, `achadosPorMes`, `resumoAuditoria`, `buscarSemelhantes`.
O modelo nunca escreve SQL; as consultas são constantes do código e os parâmetros passam por validação (enums, inteiros com limites, órgão/auditoria que existam; nome ambíguo é recusado).

### 3.4 Resumo executivo da auditoria

Os fatos (visão geral, severidades, andamento, prazos, risco, críticos sem plano, maiores riscos) vêm de SQL e são numerados. O LLM escreve até 4 frases citando `[n]`;
a mesma validação do 3.3 reprova números inventados, citações inexistentes e leis. Reprovado ou sem Ollama: texto fixo montado em código (a resposta continua 200).

## 4. Segurança e privacidade

| Risco | Proteção | Onde |
|-------|----------|------|
| Dados saírem da máquina | Trava de host, sem redirecionamento, sem endereço externo no código | `iaLocal.js`, `ia.js`, `ia-local.test.js` |
| Prompt injection | Texto do usuário/relatório/pergunta delimitado como dado; tags removidas; instrução de ignorar ordens; **o modelo não executa nada**: só escolhe ferramentas validadas | `filtroIA.js`, prompts, testes de injeção |
| Alucinação de leis e números | Filtro de lei/artigo/decreto e de números fora da fonte; trecho de origem literal na importação | `filtroIA.js`, `importacao.js`, `perguntas.js` |
| SQL gerado pelo modelo | Não existe: consultas fixas e parâmetros validados | `perguntas.js` |
| Gravação indevida | Revisão humana e transação; só o autor da análise confirma | `iaImportacao.js` |
| Abuso/custo | Limite por usuário (`IA_LIMITE_POR_MINUTO`), tamanho máximo de entrada, `timeout` | `limiteTaxa.js`, `validacao.js` |
| Vazamento de texto digitado | `ia_uso.detalhe` guarda só métricas, nunca o texto da pergunta/achado | `usoIA.js` |
| Dados pessoais | Evitar no texto livre; processamento local; ver README (LGPD) | README seção 5 |

## 5. Limitações

- **Modelos pequenos erram** (o melhor medido acertou 79,2% no dataset de teste). A sugestão é apoio, não decisão; no modo `hibrido`, a confiança "alta" significa concordância entre dois métodos, não certeza.
- O **dataset de avaliação** (48 achados fictícios) é pequeno; os números servem para escolher o modelo, não prometem o mesmo desempenho em dados reais.
- O kNN tem pouco sinal para a gravidade: a similaridade por embeddings captura o **assunto**, não a severidade (ver 6.2); por isso ele é só apoio no modo padrão.
- A validação garante a **ligação com os fatos**, não a correção do raciocínio: a redação do modelo pode conter generalizações e deve ser revisada.
- A defesa contra *prompt injection* é em camadas (delimitação + validação + o modelo não age); não é garantia absoluta.
- O Pergunte ao SAAC cobre as ferramentas listadas; perguntas fora delas recebem "não consegui responder com os dados do sistema".
- Importação lê **texto** (PDF e Word devem ser copiados como texto); limite de 40.000 caracteres (~15 páginas).
- A primeira chamada de um modelo grande pode levar minutos (carga do modelo); `OLLAMA_KEEP_ALIVE` reduz isso nas seguintes.

## 6. Resultados medidos

Fonte: [AVALIACAO.md](AVALIACAO.md) e `avaliacao.json` (gerados por `npm run ia:avaliar` com a configuração final; validação *leave-one-out* em 48 achados fictícios, 12 por severidade).
Máquina: Intel Core i5-13420H, 16 GB de RAM, Windows 11, Ollama local.

### 6.1 Escolha do modelo e do modo (severidade)

| Modelo | Modo | Acurácia | Erro ordinal médio | Tempo médio | Saídas inválidas |
|---|---|---:|---:|---:|---:|
| — (sem LLM) | kNN apenas | 22,9% | 1,00 | 0,6 s* | — |
| `llama3.2:3b` | LLM puro | 68,8% | 0,333 | 2,0 s | 0% |
| `llama3.2:3b` | Híbrido | 56,3% | 0,438 | 2,5 s | 0% |
| `llama3.1:8b` | **LLM puro** | **79,2%** | **0,208** | 4,7 s | 0% |
| `llama3.1:8b` | Híbrido | 68,8% | 0,313 | 5,4 s | 0% |
| `qwen2.5:7b` | LLM puro | 72,9% | 0,292 | 3,1 s | 0% |
| `qwen2.5:7b` | Híbrido | 72,9% | 0,313 | 3,9 s | 0% |

\* tempo do embedding da consulta.

**Configuração padrão: `llama3.1:8b` com `IA_MODO_SEVERIDADE=llm`** (maior acurácia e menor erro ordinal medidos). `OLLAMA_MODEL` e `IA_MODO_SEVERIDADE` continuam configuráveis.

### 6.2 Por que o padrão mudou (decisão baseada nos números)

Numa primeira versão o padrão era o modo híbrido, escolhido pela regra "maior acurácia no híbrido" (`qwen2.5:7b`, 68,8%). O benchmark mostrou que isso era o caminho errado:

- **O híbrido não superou o LLM puro em nenhum modelo, em duas execuções independentes.** Na execução anterior: `llama3.1:8b` 79,2% (LLM) × 64,6% (híbrido); `llama3.2:3b` 66,7% × 56,3%; `qwen2.5:7b` 70,8% × 68,8%. Na execução final, o melhor caso do híbrido foi um empate (`qwen2.5:7b`, 72,9%). A variação entre execuções é de alguns pontos (temperatura 0,1, não zero), mas a conclusão se repete.
- **O kNN sozinho é fraco** (22,9%, abaixo do acaso de 25%): a similaridade por embeddings captura o *assunto* do achado, não a *gravidade*. No dataset há assuntos parecidos com severidades diferentes, e os exemplos vizinhos puxam o modelo para o lado errado.
- **A confiança por concordância não foi um bom indicador:** com `llama3.1:8b` a acurácia foi 44,4% quando LLM e kNN concordaram e 74,4% quando divergiram (com `qwen2.5:7b`, 60% × 78,8%). Por isso, no modo padrão não se calcula confiança.
- **Decisão:** o kNN deixa de influenciar a decisão e fica como **apoio**: a tela mostra "achados parecidos (apoio)" com link, para o auditor conferir, sem alterar a severidade nem rotular confiança. O código do modo híbrido foi **mantido** (`IA_MODO_SEVERIDADE=hibrido` e o benchmark), para reavaliar quando houver uma base real maior.
- O dataset é pequeno (48 itens fictícios): os números orientam a escolha, não prometem o mesmo desempenho em dados reais.

### 6.3 Tempos reais por funcionalidade (`llama3.1:8b`, modo `llm`, Ollama local, modelo carregado)

Rodada manual contra o Ollama real, banco temporário com os dados de demonstração. A primeira chamada paga a **carga do modelo** (20 s nesta rodada; já chegou a 158 s na primeira vez após o download, por causa do disco); depois, `OLLAMA_KEEP_ALIVE` o mantém na memória.

| Funcionalidade | Exemplo | Tempo | Resultado |
|---|---|---:|---|
| Severidade | "Compra emergencial repetida sem justificativa" | 6,0 s | Alto, 5 achados parecidos (apoio) |
| | "Atraso na publicação de relatórios" | 2,8 s | Baixo |
| | "Pagamento a fornecedor sem nota fiscal" | 2,9 s | Alto |
| Importar relatório | relatório de exemplo (3.268 caracteres, 2 blocos) | **63,0 s** | 6 candidatos, 1 descartado |
| Pergunte ao SAAC | "Quantos achados críticos estão em aberto?" | 5,7 s | `contarAchados` |
| | "Quais órgãos têm o pior índice de conformidade?" | 8,0 s | `topOrgaos` (resposta em texto fixo: a validação reprovou a redação do modelo) |
| | "Quais achados estão atrasados na Prefeitura?" | 7,3 s | `listarAtrasados` |
| Resumo executivo | 3 auditorias de demonstração | 5,1 a 5,8 s | narrativa da IA validada nas 3 |

**Nenhum recurso passou de 90 s com o modelo carregado nestes exemplos. Ressalva importante: a importação cresce com o tamanho do relatório** (cerca de 30 s por bloco de ~2.000 caracteres). Um relatório de 6.000 caracteres (3 blocos) já passa de 90 s, e o máximo de 40.000 caracteres (até 30 blocos) pode levar vários minutos; a tela avisa que "pode levar de alguns segundos a alguns minutos". Para relatórios grandes, `OLLAMA_MODEL=llama3.2:3b` ou `qwen2.5:7b` reduz o tempo (cerca de 35% a 55% menos por chamada, com acurácia menor na severidade).
