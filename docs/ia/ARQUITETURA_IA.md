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

### 3.1 Severidade híbrida (kNN + LLM)

```mermaid
flowchart TD
    T[Título + descrição digitados] --> E[Embedding nomic-embed-text]
    E --> K[kNN K=5 sobre achados já classificados<br/>voto ponderado pela similaridade]
    T --> P[Prompt: critérios de severidade + vizinhos<br/>como exemplos delimitados]
    K --> P
    P --> L[LLM com JSON Schema<br/>severidade, justificativa, confiança]
    L --> V[Validação: enum, justificativa sem lei/artigo/número novo]
    V --> C{Código compara<br/>LLM x kNN}
    K --> C
    C -- concordam --> A[Confiança ALTA]
    C -- divergem --> B[Confiança BAIXA + alerta]
    C -- sem vizinhos --> M[Confiança MÉDIA]
    A --> R[Sugestão + evidências com link<br/>Aceitar ou Descartar]
    B --> R
    M --> R
    R --> U[(ia_uso)]
```

A severidade final é a do **LLM**; o kNN fornece exemplos e a medida de concordância. **Quem decide a confiança é o código**: o modelo dizer "alta" não altera nada (há teste).
Os critérios de severidade estão em [CRITERIOS_SEVERIDADE.md](CRITERIOS_SEVERIDADE.md) e fazem parte do prompt.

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

- **Modelos pequenos erram.** A sugestão é apoio, não decisão; a confiança "alta" significa concordância entre dois métodos, não certeza.
- O **dataset de avaliação** (48 achados fictícios) é pequeno; os números servem para escolher o modelo, não prometem o mesmo desempenho em dados reais.
- Com poucos achados classificados, o kNN tem pouco sinal: a similaridade por embeddings captura o **assunto**, não a gravidade (ver resultados).
- A validação garante a **ligação com os fatos**, não a correção do raciocínio: a redação do modelo pode conter generalizações e deve ser revisada.
- A defesa contra *prompt injection* é em camadas (delimitação + validação + o modelo não age); não é garantia absoluta.
- O Pergunte ao SAAC cobre as ferramentas listadas; perguntas fora delas recebem "não consegui responder com os dados do sistema".
- Importação lê **texto** (PDF e Word devem ser copiados como texto); limite de 40.000 caracteres (~15 páginas).
- A primeira chamada de um modelo grande pode levar minutos (carga do modelo); `OLLAMA_KEEP_ALIVE` reduz isso nas seguintes.

## 6. Resultados medidos

Fonte: [AVALIACAO.md](AVALIACAO.md) e `avaliacao.json` (gerados por `npm run ia:avaliar`; validação *leave-one-out* em 48 achados fictícios, 12 por severidade).
Máquina: Intel Core i5-13420H, 16 GB de RAM, Windows 11, Ollama local (CPU/GPU conforme o equipamento).

### 6.1 Escolha do modelo (severidade)

| Modelo | Modo | Acurácia | Erro ordinal médio | Tempo médio | Saídas inválidas |
|---|---|---:|---:|---:|---:|
| — (sem LLM) | kNN apenas | 22,9% | 1,00 | 1,4 s* | — |
| `llama3.2:3b` | LLM apenas | 66,7% | 0,354 | 1,4 s | 0% |
| `llama3.2:3b` | Híbrido | 56,3% | 0,458 | 3,1 s | 0% |
| `llama3.1:8b` | LLM apenas | **79,2%** | 0,208 | 4,1 s | 0% |
| `llama3.1:8b` | Híbrido | 64,6% | 0,354 | 5,9 s | 0% |
| `qwen2.5:7b` | LLM apenas | 70,8% | 0,313 | 2,8 s | 0% |
| `qwen2.5:7b` | Híbrido | **68,8%** | 0,326 | 4,6 s | 4,2% (2) |

\* o tempo do kNN é o do embedding da consulta. A duração total registrada no arquivo (cerca de 19 h) inclui a **suspensão do computador durante a noite**; os tempos por chamada acima não são afetados.

**Modelo padrão: `qwen2.5:7b`**, pela regra definida para a sprint (maior acurácia no **modo híbrido**, que é o modo usado pelo sistema; empate decide pelo menor tempo). Basta `OLLAMA_MODEL` para trocar.

### 6.2 O que os números dizem (sem maquiagem)

- **O kNN sozinho é fraco** (22,9%, abaixo do acaso de 25%): a similaridade por embeddings captura o *assunto* do achado, não a *gravidade*. No dataset de teste há assuntos parecidos com severidades diferentes.
- **No benchmark, o híbrido ficou abaixo do "só LLM" nos três modelos** (por exemplo `llama3.1:8b`: 79,2% → 64,6%). Os exemplos vizinhos, quando de severidade diferente, puxam o modelo para o lado errado. A melhor configuração medida para acurácia pura é `llama3.1:8b` em modo LLM (79,2%, erro ordinal 0,208).
- **A confiança "alta" (concordância) não foi um bom indicador neste dataset**: com `llama3.1:8b`, a acurácia foi 36,4% quando LLM e kNN concordaram e 73% quando divergiram. Por isso a tela descreve a confiança literalmente ("a IA e os achados parecidos concordam") e mostra as evidências para o auditor julgar.
- O dataset é pequeno (48 itens, 4 por tema); com uma base real, maior e do próprio órgão, o kNN tende a ter mais sinal. **Próximo passo recomendado:** reavaliar com dados reais e decidir se o modo padrão deve ser o LLM puro com os vizinhos só como evidência.
- A escolha do modelo padrão seguiu a regra pré-definida; os números acima permitem ao professor e ao usuário verificar essa decisão.

### 6.3 Tempos reais por funcionalidade (`qwen2.5:7b`, Ollama local, modelo já carregado)

Rodada manual curta contra o Ollama real, banco temporário com os dados de demonstração. A primeira chamada paga a **carga do modelo** (29 s nesta rodada; na primeira vez após o download chegou a 158 s por causa do disco); depois, `OLLAMA_KEEP_ALIVE` mantém o modelo na memória.

| Funcionalidade | Exemplo | Tempo | Resultado |
|---|---|---:|---|
| Severidade híbrida | "Compra emergencial repetida sem justificativa" | 2,4 s | Alto, 5 evidências |
| | "Atraso na publicação de relatórios" | 2,7 s | Baixo, 5 evidências |
| | "Pagamento a fornecedor sem nota fiscal" (R$ 200.000,00) | 2,6 s | Alto, 5 evidências |
| Importar relatório | relatório de exemplo (3.230 caracteres) | 59,7 s | 7 candidatos, 0 descartados (2 deles quase repetidos: "Diárias..." aparece duas vezes) |
| Pergunte ao SAAC | "Quantos achados críticos estão em aberto?" | 4,6 s | `contarAchados` → "Há 1 achado crítico..." |
| | "Quais órgãos têm o pior índice de conformidade?" | 4,8 s | `topOrgaos` |
| | "Quais achados estão atrasados na Prefeitura?" | 6,4 s | `contarAchados` + `listarAtrasados` |
| Resumo executivo | 3 auditorias de demonstração | 2,1 a 4,7 s | narrativa da IA validada nas 3 (depois da correção descrita abaixo) |

**Achado da rodada real:** na primeira passada, 2 dos 3 resumos executivos foram reprovados pelo validador porque o modelo **esqueceu as citações** `[n]` (os números estavam corretos). O prompt ganhou um exemplo de formato e há uma segunda tentativa; com isso os 3 passaram. Quando as duas tentativas falham, o texto fixo continua sendo a rede de segurança.
