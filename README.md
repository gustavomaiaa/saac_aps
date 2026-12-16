# SAAC — Sistema de Achados de Auditoria e Conformidade

[![CI](https://github.com/gustavomaiaa/saac_aps/actions/workflows/ci.yml/badge.svg)](https://github.com/gustavomaiaa/saac_aps/actions/workflows/ci.yml)

## Índice

1. [Objetivo](#1-objetivo)
2. [Requisitos funcionais](#2-requisitos-funcionais)
3. [Arquitetura](#3-arquitetura)
4. [Padrões aplicados](#4-padrões-aplicados)
5. [IA local e privacidade (LGPD)](#5-ia-local-e-privacidade-lgpd)
6. [Rastreabilidade: requisito → tela/endpoint → teste](#6-rastreabilidade-requisito--telaendpoint--teste)
7. [Como rodar](#7-como-rodar)
8. [Usuários de teste](#8-usuários-de-teste)
9. [Endpoints da API](#9-endpoints-da-api)
10. [Estrutura de pastas](#10-estrutura-de-pastas)
11. [Regras de negócio](#11-regras-de-negócio)
12. [Segurança](#12-segurança)
13. [Limitações conhecidas](#13-limitações-conhecidas)

---

## 1. Objetivo

O SAAC permite que auditores registrem **achados de auditoria** vinculados a **órgãos auditados**, acompanhem a
situação de cada achado (Em aberto → Em análise → Implementado/Rejeitado), consultem indicadores em um dashboard e
exportem relatórios. Uma **IA local (Ollama)** apoia o auditor sugerindo recomendações e interpretando padrões nos dados,
**sem que nenhuma informação saia da máquina**. Toda alteração é rastreável (histórico com desfazer e trilha de auditoria).

Stack: Node.js + Express, SQLite nativo (`node:sqlite`), JWT, HTML/CSS/JavaScript puro e Ollama.

## 2. Requisitos funcionais

| ID | Requisito |
|----|-----------|
| RF01 | Cadastro e login de usuários com senha protegida por hash e sessão por JWT |
| RF02 | CRUD de órgãos (não excluir órgão que possui achados) |
| RF03 | CRUD de achados vinculados a um órgão, com severidade, status e recomendação |
| RF04 | Listar achados com filtros (severidade, status, órgão), busca textual e paginação |
| RF05 | Exclusão lógica de achados (o registro é preservado) |
| RF06 | Dashboard com totais, distribuição por severidade/status e órgãos com mais achados |
| RF07 | Recomendação automática por IA local, editável, com Aceitar/Descartar |
| RF08 | Análise de padrões por IA local sobre fatos calculados pelo sistema |
| RF09 | Explicabilidade e métricas da IA (modelo, tempo, base utilizada, taxa de aceitação) |
| RF10 | Histórico de edições e desfazer da última edição (padrão Memento) |
| RF11 | Trilha de auditoria (quem fez o quê e quando) de criar, editar, excluir e restaurar achados |
| RF12 | Exportação de achados em CSV respeitando os filtros |
| RF13 | Relatório imprimível (resumo, análise de padrões e tabela de achados) |
| RF14 | Permissões: só o criador do achado ou um administrador edita, exclui e desfaz achados; só o administrador cria, edita e exclui órgãos |
| RF15 | Proteções: validação de entrada, erros sem vazamento, segredo JWT obrigatório, cadastro por convite, limites de taxa, cabeçalhos de segurança e CORS restrito |
| RF16 | Severidade sugerida por IA local (valor validado, justificativa curta), confirmada pelo usuário |
| RF17 | Achados semelhantes por embeddings, com alerta de possível duplicidade ao cadastrar |
| RF18 | CRUD de planos de ação de cada achado (responsável, prazo, status, vencimento e progresso) |
| RF19 | Máquina de estados do achado, com justificativa para rejeitar e reabrir |
| RF20 | Prazo limite (SLA) por severidade, indicador de atraso e pontuação de risco |
| RF21 | Índice de conformidade, ranking e detalhe de cada órgão |
| RF22 | Indicadores de prazos e resolução no dashboard e no relatório |
| RF23 | Prazo de plano sugerido por IA local e conferido pelo sistema contra o SLA |
| RF24 | **Auditorias** (Sprint VI): cadastro, estados (Planejada → Em execução → Concluída/Cancelada), vínculo de achados do mesmo órgão e indicadores calculados por SQL |
| RF25 | Conclusão de auditoria com regras: ao menos 1 achado (ou justificativa de "sem achados") e nenhum Crítico "Em aberto" sem plano de ação; reabertura só por administrador |
| RF26 | Relatório imprimível e CSV por auditoria |
| RF27 | **Classificador de severidade** com modo configurável (`IA_MODO_SEVERIDADE`): `llm` (padrão, LLM puro com achados parecidos como apoio) ou `hibrido` (kNN + LLM com confiança), e avaliação medida (`npm run ia:avaliar`) |
| RF28 | Tela **Qualidade da IA** (administrador): aceitação por tipo de uso, tempos, modelo atual e último benchmark |
| RF29 | **Importar relatório de auditoria**: a IA extrai candidatos a achado, o auditor revisa e só então grava |
| RF30 | **Pergunte ao SAAC**: perguntas em linguagem natural respondidas só com consultas prontas ao banco, com fontes visíveis |
| RF31 | **Resumo executivo da auditoria**: fatos do SQL + narrativa curta validada em código |

## 3. Arquitetura

```mermaid
flowchart LR
    N["Navegador<br/>(HTML/CSS/JS puro)"] -->|"HTTP + JWT<br/>JSON"| E["API Express<br/>routes → services → db"]
    E -->|"node:sqlite"| S[("SQLite<br/>saac.db")]
    E -->|"HTTP local<br/>/api/generate"| O["Ollama<br/>llama3.1:8b<br/>(na própria máquina)"]
```

Dentro do backend, as responsabilidades ficam em camadas:

```mermaid
flowchart TB
    subgraph Apresentação
      F["frontend/*.html + js/"]
    end
    subgraph "Lógica (backend)"
      M["middleware<br/>auth, limiteLogin, helmet, cors"]
      R["routes<br/>auth, orgaos, achados, planos, dashboard, ia"]
      V["services<br/>regras, consultas, ia, padroes, auditoria"]
      ME["memento/achado.js"]
    end
    subgraph Dados
      D["db.js<br/>tabelas, migrações, views"]
    end
    F --> M --> R --> V
    R --> ME
    V --> D
    ME --> D
    R --> D
```

## 4. Padrões aplicados

### 4.1 Cliente-Servidor em três camadas

- **Apresentação:** frontend estático (HTML/CSS/JS), sem regras de negócio críticas — o servidor revalida tudo.
- **Lógica de negócio:** Express (middlewares, rotas e serviços de IA, padrões e auditoria).
- **Dados:** SQLite com migrações idempotentes e views (`vw_achados_detalhados`, `vw_resumo_orgaos`).

### 4.2 Camadas `routes / services / db`

- `routes/` recebem a requisição, validam entrada, aplicam permissões e montam a resposta HTTP.
- `services/` concentram regras reutilizáveis e integrações (`regras.js` tem os parâmetros e fórmulas de negócio;
  `consultas.js` calcula risco, conformidade e indicadores em SQL; `relogio.js` fornece a data atual, substituível nos testes;
  `ia.js` fala com o Ollama; `padroes.js` calcula fatos e valida a resposta da IA; `auditoria.js` grava e consulta a trilha).
- `db.js` é o único ponto que abre o banco, cria tabelas/views e executa migrações.

### 4.3 Memento — `backend/memento/achado.js`

Permite **desfazer** edições de um achado sem expor o estado interno.

```mermaid
classDiagram
    class Achado {
      -estado
      +editar(campos)
      +salvar(rotulo) AchadoMemento
      +restaurar(memento)
      +resumo() copia
    }
    class AchadoMemento {
      +rotulo
      +criadoEm
      -estado congelado em WeakMap privado
    }
    class HistoricoAchado {
      -mementos pilha
      +registrar(rotulo) AchadoMemento
      +desfazer() boolean
      +listar() rotulo e criadoEm
    }
    Achado ..> AchadoMemento : cria / restaura
    HistoricoAchado o-- AchadoMemento : guarda
    HistoricoAchado --> Achado : originador
```

- `Achado` (*Originator*): estado em campo privado `#estado`; cria mementos e restaura a partir deles.
- `AchadoMemento` (*Memento*): cópia congelada (`Object.freeze`) guardada em um `WeakMap` **não exportado**; só `rotulo` e `criadoEm` ficam visíveis.
- `HistoricoAchado` (*Caretaker*): guarda a pilha e **nunca lê o estado**.
- Como o servidor não guarda memória entre requisições, os mementos são persistidos em `achados_historico` e reconstruídos
  dentro do mesmo módulo (`persistencia`), sem devolver o estado a quem chama. Os testes (`tests/memento.test.js`) provam que o estado não pode ser lido nem alterado de fora.

## 5. IA local e privacidade (LGPD)

A IA roda no **Ollama, na própria máquina** (`OLLAMA_URL`, padrão `http://localhost:11434`). Nenhum serviço externo é chamado.

| Recurso | A IA recebe | A IA **não** recebe |
|---------|-------------|---------------------|
| Recomendação | Título, descrição, severidade e nome/tipo do órgão do achado em edição | Usuários, e-mails, senhas, outros achados, histórico, auditoria |
| Severidade sugerida | Apenas título e descrição digitados no formulário | Órgão, usuários, outros achados |
| Achados semelhantes | Título e descrição (texto do achado novo e de cada achado salvo, para gerar o vetor) | Usuários, e-mails, senhas, histórico, auditoria |
| Prazo de plano | Título e severidade do achado e a descrição do plano | Órgão, usuários, outros achados |
| Análise de padrões | Apenas **fatos agregados** (contagens, rankings e percentuais) calculados pelo sistema | Títulos, descrições ou qualquer texto individual dos achados |

Medidas alinhadas a princípios da **LGPD**:

- **Minimização e finalidade (art. 6º):** só o necessário é enviado ao modelo, e apenas para apoiar o auditor.
- **Segurança (art. 6º, VII):** os dados não saem do equipamento; senhas com bcrypt; JWT; cabeçalhos de segurança.
- **Transparência:** toda resposta de IA mostra **modelo, tempo e base utilizada**; cada uso fica em `ia_uso` com o resultado (aceita/descartada).
- **Supervisão humana:** a IA é **apenas uma sugestão com confirmação humana**: nenhum resultado de IA é gravado sozinho. O auditor revisa, edita e escolhe Aceitar ou Descartar; avisos explícitos na tela.
- **Rastreabilidade:** a trilha de auditoria registra quem alterou cada achado, e o histórico permite desfazer.
- **Atenção do usuário:** se o texto de um achado contiver dados pessoais, ele será processado pelo modelo local (sem sair da máquina), mas deve ser evitado quando desnecessário.

> Este projeto é acadêmico e este texto não substitui parecer jurídico sobre conformidade com a LGPD.

**Severidade sugerida:** a IA responde em JSON (`format: json`); o servidor faz *parse seguro* e só aceita um dos valores
`Crítico`, `Alto`, `Médio` ou `Baixo` (senão responde **502** com mensagem clara). A justificativa é cortada em no máximo 2 frases e é
**omitida** se citar leis/artigos/decretos ou números que não estejam no texto do achado. O campo é preenchido como *sugestão*: o usuário
escolhe **Aceitar** ou **Descartar**, e o uso é registrado em `ia_uso` (tipo `severidade`) e exibido nas métricas.

**Achados semelhantes:** usa o modelo de embeddings **`nomic-embed-text`** (`ollama pull nomic-embed-text`). O vetor de cada achado fica na
tabela `achados_embedding` (JSON, modelo e data), gerado em segundo plano ao criar/editar, ou em lote com `npm run embeddings`
(o `npm run seed` também tenta gerar). A comparação é por **cosseno calculado em JavaScript**; a API devolve os 3 mais parecidos com
similaridade ≥ limiar (`SEMELHANTES_LIMIAR`, padrão 0,80) e marca **possível duplicidade** quando o melhor passa de
`SEMELHANTES_LIMIAR_DUPLICIDADE` (padrão 0,90). Se o Ollama ou o modelo de embeddings estiver ausente, o formulário continua normal, apenas sem a
sugestão (a API responde 503 com "Execute: ollama pull nomic-embed-text").

**Como a análise de padrões evita erros:** o sistema compara os números em JavaScript e gera *fatos numerados* prontos
(ex.: "[2] A severidade mais frequente é Alto, com 5 de 12 achados (42%)."). O modelo (temperature 0.2, `num_predict` 400) **interpreta** os fatos
em 3 observações — *Risco*, *Concentração* e *Tendência* — mais uma *Ação prioritária*, citando os fatos entre colchetes (ex.: `[2][6]`).
Cada linha é validada: citação `[n]` inexistente, ausência de citação, números fora dos fatos, linha cortada ou **cópia quase idêntica de um fato** são
**descartados**; com menos de 2 observações úteis, só os fatos são exibidos, com a mensagem "A IA não conseguiu interpretar com segurança; veja os fatos acima."
Regras determinísticas adicionais: (1) linha que cita **status** fora de *Em aberto / Em análise / Implementado / Rejeitado* (ex.: "Resolvido", "Fechado",
"Concluído", "Pendente") ou **severidade** fora de *Crítico / Alto / Médio / Baixo* é descartada; (2) se o fato dos meses indicar **empate**, a linha de *Tendência* do modelo é
substituída pela frase fixa "Os achados estão distribuídos de forma uniforme entre os meses com mais registros [n]." (nada de "aumentar", "queda" etc.); (3) a *Ação prioritária*
descartada é substituída por "Priorizar o acompanhamento dos órgãos reincidentes [n]." (ou, sem reincidentes, por uma ação neutra). As linhas padronizadas pelo sistema são contadas
(`linhas_substituidas`) e informadas no dashboard.
No dashboard, os "Fatos calculados" ficam recolhidos e a "Interpretação da IA" aparece em destaque. A validação garante a *ligação com os fatos*, não a
*correção do raciocínio*: o texto interpretativo do modelo pode conter generalizações sem base e deve ser revisado.
**Recomendação validada no servidor:** a saída passa pelo mesmo filtro da justificativa da severidade (`services/filtroIA.js`): se citar **lei, artigo, decreto, inciso, portaria, resolução ou §**, ou
**números que não constem do achado** (valores, prazos, percentuais), ela é **substituída** por uma mensagem padrão ("Recomendação omitida: …") e registrada como descartada; textos acima de 2.000 caracteres são reduzidos.
**Texto do usuário como dado:** nos prompts de severidade e recomendação, o texto digitado (título, descrição, nome do órgão) vai entre `<achado>…</achado>` (tags digitadas pelo usuário são removidas) com a instrução de **ignorar ordens contidas nele**
(defesa em camadas contra *prompt injection*; não é garantia absoluta — ver limitações). Se o Ollama estiver desligado, o restante do sistema continua
funcionando e a IA informa "IA local indisponível. Verifique se o Ollama está em execução."

### 5.1 Sprint VI: IA 100% local e validada

Arquitetura completa (diagramas, segurança, limitações e métricas reais): [docs/ia/ARQUITETURA_IA.md](docs/ia/ARQUITETURA_IA.md).
Metas e critérios da sprint: [docs/SPRINT_VI.md](docs/SPRINT_VI.md).

**Trava de IA 100% local.** `OLLAMA_URL` só pode apontar para `localhost`, `127.0.0.1` ou `host.docker.internal` (e, somente dentro do container do backend, para o serviço `ollama` do compose). Qualquer outro host
(inclusive um nome parecido, como `localhost.evil.com`, ou credenciais na URL) faz o servidor **recusar a inicialização** com mensagem clara, e a mesma
checagem é repetida em cada chamada; redirecionamentos HTTP são recusados. Coberto por `tests/ia-local.test.js`.

**Princípios (todas as funcionalidades de IA):** a IA só interpreta, extrai ou redige; números e consultas vêm de SQL/código; toda saída é validada
(esquema JSON, valores permitidos, números e referências); nada é gravado sem revisão humana; o texto do usuário vai delimitado como *dado*;
cada uso entra em `ia_uso` (modelo, tempo, métricas) com limite por usuário e aviso "gerado por IA, revise".
A saída estruturada usa **JSON Schema** no campo `format` do Ollama; `keep_alive` e `num_ctx` são configuráveis.

| Funcionalidade | Onde | O que a IA faz | O que o código garante |
|---|---|---|---|
| Severidade sugerida | Cadastro de achado, `POST /api/ia/severidade` | LLM sugere severidade e justificativa (saída em JSON Schema, validada) | Modo `llm` (padrão): achados parecidos (kNN, K=5) só como apoio, sem influenciar decisão nem confiança. Modo `hibrido`: os vizinhos entram no prompt e a concordância define a confiança (alta/baixa + alerta) |
| Importar relatório | `importar.html`, `POST /api/ia/importar` | Extrai candidatos a achado de texto de relatório | Trecho de origem literal no texto, números e leis só se existirem no relatório, deduplicação, duplicata marcada por embedding; **nada é gravado antes da confirmação** |
| Pergunte ao SAAC | `perguntar.html`, `POST /api/ia/perguntar` | Escolhe até 3 ferramentas de uma lista fixa e redige a resposta | Parâmetros validados; SQL fixo no código; resposta só vale se citar fontes [n] reais e números dos fatos; senão, texto fixo; roteador de palavras-chave de reserva |
| Resumo executivo | `auditoria-relatorio.html`, `GET /api/ia/relatorio-auditoria/:id` | Redige 4 frases sobre os fatos da auditoria | Fatos do SQL; mesma validação de números e citações; texto fixo de reserva |
| Qualidade da IA | `qualidade-ia.html` (admin) | — | Métricas de `ia_uso` e do último benchmark (`docs/ia/avaliacao.json`) |

**Severidade: llm (padrão) ou hibrido.** O benchmark (`docs/ia/AVALIACAO.md`) mostrou que o modo híbrido (kNN + LLM) **não superou o LLM puro** em nenhum dos 3 modelos
(melhor LLM puro: `llama3.1:8b`, 79,2%; o kNN sozinho acerta 22,9%, pois embeddings capturam o assunto e não a gravidade). Por isso o padrão é `IA_MODO_SEVERIDADE=llm` com `llama3.1:8b`:
a severidade vem do LLM puro e os achados parecidos aparecem só como **apoio** ("achados parecidos (apoio)"), sem influenciar a decisão nem a confiança.
O modo `hibrido` continua disponível por configuração e pelo benchmark. Detalhes e tempos reais: [docs/ia/ARQUITETURA_IA.md](docs/ia/ARQUITETURA_IA.md).
A importação de relatórios é a funcionalidade mais lenta: cerca de 30 s por bloco de ~2.000 caracteres (o relatório de exemplo levou 63 s); relatórios grandes podem levar vários minutos.

**Avaliação medida.** `npm run ia:avaliar` (script manual, usa o Ollama real) faz validação *leave-one-out* sobre `docs/ia/dataset_severidade.json`
(48 achados rotulados segundo `docs/ia/CRITERIOS_SEVERIDADE.md`) nos modos kNN, LLM e híbrido e grava `docs/ia/AVALIACAO.md` e `docs/ia/avaliacao.json`.
Os testes automatizados **nunca** usam o Ollama real: usam `tests/fake-ollama.js`.

## 6. Rastreabilidade: requisito → tela/endpoint → teste

| Requisito | Tela | Endpoint(s) | Teste automatizado |
|-----------|------|-------------|--------------------|
| RF01 Cadastro/login | `cadastro.html` (com código de convite), `login.html` | `POST /api/auth/cadastro`, `POST /api/auth/login`, `GET /api/auth/verify` | `achados-validacao` (cadastro), `convite-permissoes` (convite, segredo), `permissoes`, `seguranca` (hash bcrypt), `limites` (bcrypt assíncrono) |
| RF02 Órgãos | `orgaos.html` (botões só para admin) | `/api/orgaos` | `exclusao` (409 e remoção lógica), `convite-permissoes` (401/403), `entrada-erros` |
| RF03 Achados | `achados.html` | `POST/GET/PUT/DELETE /api/achados` | `achados-validacao`, `entrada-erros` (tipos/tamanhos), `dados-tempo` (versão/409), `ia` (recomendação no CRUD) |
| RF04 Filtros/paginação | `achados.html` | `GET /api/achados?...` | `achados-filtros` |
| RF05 Exclusão lógica | `achados.html` | `DELETE /api/achados/:id` | `exclusao` |
| RF06 Dashboard | `dashboard.html` | `GET /api/dashboard` | `dashboard` |
| RF07 Recomendação IA | `achados.html` (Gerar com IA) | `POST /api/ia/recomendacao`, `POST /api/ia/uso/:id/resultado` | `ia` (sucesso, 503, 504, 502), `ia-injecao` (filtro, delimitação, prompt injection) |
| RF08 Análise de padrões | `dashboard.html` | `GET /api/ia/padroes` | `ia` (fatos, número inventado, sem linhas válidas) |
| RF09 Métricas IA | `dashboard.html` | `GET /api/ia/metricas`, `GET /api/ia/status` | `ia` (métricas) |
| RF10 Histórico/desfazer | `achados.html` (edição) | `GET .../historico`, `POST .../desfazer` | `memento` |
| RF11 Auditoria | `achados.html` (aba Histórico de auditoria, horário de Fortaleza) | `GET /api/achados/:id/auditoria` | `auditoria`, `dados-tempo` (fuso) |
| RF12 CSV | `achados.html` (Exportar CSV) | `GET /api/achados/exportar.csv` | `csv` |
| RF13 Relatório | `relatorio.html` | `GET /api/dashboard`, `GET /api/achados` | cobertura indireta pelos testes dos endpoints (tela verificada manualmente) |
| RF14 Permissões | `achados.html` e `orgaos.html` (botões por perfil) | `PUT/DELETE/POST desfazer` de achados e `POST/PUT/DELETE` de órgãos → 403 | `permissoes`, `convite-permissoes` |
| RF15 Proteções | `login.html`, `cadastro.html` e telas de IA (mensagens 400/403/429) | `POST /api/auth/*`, `/api/ia/*` | `seguranca`, `entrada-erros`, `convite-permissoes`, `limites` |
| RF16 Severidade sugerida | `achados.html` (Sugerir severidade com IA) | `POST /api/ia/severidade` | `ia-severidade-semelhantes` (válida, inválida 502, justificativa, 503) |
| RF17 Achados semelhantes | `achados.html` (Achados parecidos / duplicidade) | `GET /api/ia/semelhantes`, `npm run embeddings` | `ia-severidade-semelhantes` (cosseno, limiar, modelo ausente, reindexação), `dados-tempo` (vetor sem corrida) |
| RF18 Planos de ação | `achados.html` (aba Planos de ação) | `/api/achados/:id/planos`, `/api/planos/:id` | `planos`, `regras-orgaos-planos` |
| RF19 Máquina de estados | `achados.html` (status e justificativa) | `PUT /api/achados/:id` | `regras-achados` |
| RF20 SLA e risco | `achados.html` (colunas Prazo e Risco, filtro "Só atrasados") | `GET /api/achados?atrasados=1&ordem=risco` | `regras-achados` |
| RF21 Conformidade | `orgaos.html`, `orgao.html` | `/api/orgaos/ranking`, `/api/orgaos/:id/detalhe` | `regras-orgaos-planos` |
| RF22 Indicadores | `dashboard.html`, `relatorio.html` | `GET /api/dashboard` | `regras-dashboard` |
| RF23 Prazo sugerido | `achados.html` (Sugerir prazo com IA) | `POST /api/ia/prazo-plano` | `regras-orgaos-planos` |
| RF24 Auditorias | `auditorias.html`, `auditoria.html` | `/api/auditorias`, `/api/auditorias/:id/achados` | `auditorias`, `auditorias-migracao` |
| RF25 Conclusão e reabertura | `auditoria.html` (estado) | `PUT /api/auditorias/:id` → 409/403 | `auditorias` (regras de transição, crítico sem plano, admin reabre) |
| RF26 Relatório e CSV da auditoria | `auditoria-relatorio.html` | `GET /api/auditorias/:id/relatorio`, `.../exportar.csv` | `auditorias` |
| RF27 Severidade (modos llm e hibrido) e avaliação | `achados.html` (evidências), `npm run ia:avaliar` | `POST /api/ia/severidade` | `classificador`, `avaliacao-ia`, `ia-severidade-semelhantes` |
| RF28 Qualidade da IA | `qualidade-ia.html` (admin) | `GET /api/ia/qualidade` | `qualidade-ia` |
| RF29 Importar relatório | `importar.html` | `POST /api/ia/importar`, `POST /api/ia/importar/confirmar` | `importacao` |
| RF30 Pergunte ao SAAC | `perguntar.html` | `POST /api/ia/perguntar` | `perguntas` (ferramentas, escolha inválida, fora de escopo, injeção, limite) |
| RF31 Resumo executivo | `auditoria-relatorio.html` | `GET /api/ia/relatorio-auditoria/:id` | `relatorio-executivo` |
| Trava de IA local | — | início do servidor e `services/ia.js` | `ia-local` |
| Dados de demonstração e migração | — | `npm run seed`, `npm run demo` | `seed`, `migracao-demo` |

## 7. Como rodar

Requisitos: **Node.js 22.5+** (módulo `node:sqlite`; a partir do **22.13** a busca de achados ignora acentos, veja a seção 13) e, para a IA, o **Ollama**. O CI valida o projeto no **Node 22**
(`npm ci` + `npm test`, 347 testes, e um teste de fumaça do docker compose), e o desenvolvimento local foi feito no Node 24.

### 7.1 Ollama (IA local)

```bash
# instale em https://ollama.com/download e depois:
ollama pull llama3.1:8b           # modelo de texto padrão (o de maior acurácia no benchmark, ver docs/ia/AVALIACAO.md)
ollama pull llama3.2:3b          # (opcional) modelo menor e mais rápido: defina OLLAMA_MODEL=llama3.2:3b
ollama pull nomic-embed-text     # embeddings (achados semelhantes)
```

### 7.2 Local (sem Docker)

```bash
cd backend
npm install
copy .env.example .env        # Linux/macOS: cp .env.example .env  — depois PREENCHA JWT_SECRET e CODIGO_CONVITE (ver abaixo)
npm start                     # API em http://localhost:3000
npm run seed                  # (opcional) dados de demonstração (gera embeddings se o Ollama estiver no ar)
npm run embeddings            # (opcional) gera embeddings dos achados existentes (--todos para regenerar)
npm test                      # testes (não exigem Ollama)
```

**Demonstração sem tocar no seu banco:** `npm run demo` recria o `backend/demo.db` do zero (datas relativas a hoje) e
`npm run demo:start` sobe a API usando esse arquivo. A verificação do fluxo no navegador está em
`scripts/verificacao-sprint5.js` (exige `playwright-core` instalado fora do projeto; ver o cabeçalho do arquivo).

```bash
npm run demo && npm run demo:start
```

Frontend (estático) — o CORS libera por padrão `http://localhost:5500`, `http://127.0.0.1:5500` e `http://localhost:8080`:

```bash
cd frontend
python -m http.server 5500    # abra http://localhost:5500/login.html
```

**Antes de iniciar (obrigatório):** o servidor **não sobe** sem um `JWT_SECRET` forte e recusa os segredos de exemplo publicados em versões antigas do projeto.
Gere um segredo e escolha o código de convite no `backend/.env`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # cole o resultado em JWT_SECRET=
# CODIGO_CONVITE=<código que você vai informar a quem for criar conta>
```

### 7.3 Rodar com Docker

Só precisa do [Docker Desktop](https://www.docker.com/products/docker-desktop/) aberto. No PowerShell, na pasta do projeto:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\docker-up.ps1 -CriarEnv   # cria o .env (na 1ª vez) e sobe tudo
docker compose exec backend node seed.js                                   # dados de exemplo
# abra http://localhost:8080  ->  admin@saac.demo / admin123
powershell -ExecutionPolicy Bypass -File scripts\docker-down.ps1           # para; o banco fica no volume
```

Sem os scripts (Windows, Linux ou macOS): copie `.env.docker.example` para `.env`, preencha `JWT_SECRET` e `CODIGO_CONVITE`
e rode `docker compose up -d --build --wait`. Sem essas duas variáveis o compose não sobe e diz qual falta.

A IA tem dois modos:

- **Ollama no computador (recomendado, mais leve):** instale o Ollama e os modelos da seção 7.1. O backend o acessa por `host.docker.internal`, sem configurar nada.
- **Ollama em container (alternativa):** `docker-up.ps1 -IA` e depois `docker-modelos.ps1`, ou
  `docker compose --env-file .env --env-file docker/ia.env up -d --build --wait`.

> **Aviso de memória (modo em container).** No Windows, o WSL2 limita a memória do Docker Desktop. O modelo de 8B em container
> pede cerca de 10 a 12 GB: crie `%UserProfile%\.wslconfig` com `[wsl2]` e, na linha seguinte, `memory=12GB`, depois rode `wsl --shutdown`
> e abra o Docker Desktop de novo. Sem essa memória, use o Ollama do computador.

Passo a passo, diagrama, variáveis, modo demonstração, backup e solução de problemas: **[docs/DOCKER.md](docs/DOCKER.md)**.

### 7.4 Variáveis de ambiente (`backend/.env`, modo local)

| Variável | Padrão | Descrição |
|----------|--------|-----------|
| `PORT` | `3000` | Porta da API |
| `JWT_SECRET` | — | Segredo dos tokens (**obrigatório**, mínimo de 32 caracteres; valores de exemplo/"troque…" são recusados e o servidor não inicia) |
| `CODIGO_CONVITE` | — | Código exigido no cadastro de novos usuários (sem ele o cadastro fica desativado) |
| `JWT_EXPIRES_IN` | `2h` | Validade do token |
| `CORS_ORIGIN` | `http://localhost:5500,http://127.0.0.1:5500,http://localhost:8080` | Origens do frontend permitidas (vírgula) |
| `LOGIN_MAX_TENTATIVAS` / `LOGIN_JANELA_MS` | `5` / `900000` | Falhas de login por **IP + e-mail** e janela (15 min) |
| `LOGIN_MAX_TENTATIVAS_IP` | `20` (4 × o limite acima) | Falhas de login somadas de um mesmo IP (contra tentar muitos e-mails) |
| `CADASTRO_LIMITE_POR_HORA` | `10` | Tentativas de cadastro por IP e por hora (inclui as com convite errado) |
| `IA_LIMITE_POR_MINUTO` | `10` | Chamadas de IA que geram texto (recomendação, severidade, padrões, importação, perguntas, resumo executivo) por **usuário** e por minuto |
| `IA_LIMITE_SEMELHANTES_POR_MINUTO` | `30` | Consultas de achados parecidos por usuário e por minuto |
| `OLLAMA_URL` | `http://localhost:11434` | Endereço do Ollama |
| `OLLAMA_MODEL` | `llama3.1:8b` | Modelo de texto (padrão: o de maior acurácia medida em `npm run ia:avaliar`; veja `docs/ia/AVALIACAO.md`) |
| `IA_MODO_SEVERIDADE` | `llm` | `llm`: a severidade vem do LLM puro e os achados parecidos aparecem só como apoio (sem influenciar decisão nem confiança). `hibrido`: kNN + LLM com exemplos no prompt e confiança calculada pelo código. Valor inválido impede o servidor de iniciar |
| `OLLAMA_TIMEOUT_MS` | `120000` | Tempo máximo de espera pela IA |
| `OLLAMA_KEEP_ALIVE` | `30m` | Quanto tempo o Ollama mantém o modelo na memória após o uso (evita recarregar a cada pedido) |
| `OLLAMA_NUM_CTX` | `4096` | Janela de contexto (tokens) enviada ao Ollama |
| `OLLAMA_EMBED_MODEL` | `nomic-embed-text` | Modelo de embeddings |
| `SEMELHANTES_LIMIAR` | `0.80` | Similaridade mínima para listar um achado parecido |
| `SEMELHANTES_LIMIAR_DUPLICIDADE` | `0.90` | Similaridade a partir da qual aparece o alerta de possível duplicidade |
| `SAAC_DB_PATH` | `backend/saac.db` | Arquivo do banco (usado pelos testes e pelo Docker) |
| `TRUST_PROXY` | — | Número de proxies reversos à frente da API, para os limites por IP usarem o IP do cliente (o compose define `1`) |

## 8. Usuários de teste

Após `npm run seed`:

| E-mail | Senha | Perfil |
|--------|-------|--------|
| `admin@saac.demo` | `admin123` | administrador |

O seed cria ainda 4 órgãos, 12 achados e planos de ação, com datas relativas ao dia em que roda: há achados atrasados e perto
do prazo, um achado com planos parciais, outro pronto para ser marcado como Implementado e órgãos nas três classes de risco
(Prefeitura: alto; Secretaria de Saúde: médio; Autarquia e Câmara: baixo). Para ver as permissões, cadastre
um segundo usuário pela tela de cadastro, informando o **código de convite** (`CODIGO_CONVITE` do `.env`); ele entra como `auditor`. O admin do seed faz login normalmente, sem convite.
Num banco sem usuários, o primeiro cadastro (também com convite) vira `admin`; o usual é rodar `npm run seed`.

## 9. Endpoints da API

Todas as rotas, exceto cadastro/login/health, exigem `Authorization: Bearer <token>`. Token ausente, inválido ou expirado → `401`.

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | `/api/health` | Verificação de saúde: versão e estado do banco (`503` se o banco não responde) |
| POST | `/api/auth/cadastro` | Cadastro **com `codigo_convite`** (1º usuário = `admin`, demais = `auditor`) |
| POST | `/api/auth/login` | Login (`429` após 5 falhas em 15 min por IP) |
| GET | `/api/auth/verify` | Valida o token e devolve o usuário |
| POST / GET | `/api/orgaos` | Criar (**somente admin**) / listar órgãos |
| GET / PUT / DELETE | `/api/orgaos/:id` | Detalhe / editar e excluir (**somente admin**; `409` se tiver achados ativos). Sem achado nenhum, o órgão é apagado; se só restam achados já excluídos, ele é removido logicamente (some das listas e o histórico fica) |
| GET | `/api/orgaos/ranking` | Órgãos ordenados pelo índice de conformidade |
| GET | `/api/orgaos/:id/detalhe` | Indicadores, achados abertos por risco e linha do tempo |
| GET / POST | `/api/achados/:id/planos` | Listar (com progresso) / criar plano de ação |
| GET / PUT / DELETE | `/api/planos/:id` | Consultar, editar (aceita `versao`) e excluir logicamente |
| POST | `/api/ia/prazo-plano` | `{ achado_id, descricao }` → `{ prazo, dias, origem, aviso }` |
| POST | `/api/achados` | Criar achado |
| GET | `/api/achados` | Listar: `severidade`, `status`, `orgao_id`, `q`, `atrasados=1`, `ordem=risco`, `pagina`, `limite` → `{ dados, total, pagina, paginas }` |
| GET | `/api/achados/exportar.csv` | CSV (UTF-8 com BOM, `;`) com os mesmos filtros |
| GET | `/api/achados/:id` | Detalhe |
| PUT | `/api/achados/:id` | Editar (snapshot + auditoria) — criador ou admin. Aceita `versao` e `motivo`; `409` para versão desatualizada ou transição inválida |
| DELETE | `/api/achados/:id` | Exclusão lógica — criador ou admin |
| GET | `/api/achados/:id/historico` | Histórico de edições (`rotulo`, `criado_em`) |
| POST | `/api/achados/:id/desfazer` | Desfaz a última edição (`409` se não há o que desfazer, se voltaria a Implementado com planos pendentes ou se o órgão daquele estado foi removido) |
| GET | `/api/achados/:id/auditoria` | Trilha de auditoria (quem, ação, quando, antes/depois, campos alterados) |
| GET | `/api/dashboard` | Totais, por severidade e status, top 5 órgãos, atrasados, taxa e tempo de resolução, planos vencidos, mensal |
| GET | `/api/ia/status` | Ollama no ar? Modelo instalado? |
| POST | `/api/ia/severidade` | `{ titulo, descricao }` → `{ severidade, justificativa, modelo, tempo_ms, uso_id }` (502 se a severidade vier inválida) |
| GET | `/api/ia/semelhantes` | `?titulo&descricao[&orgao_id&excluir_id]` → 3 mais parecidos `{ id, titulo, orgao_nome, severidade, percentual }` + `possivel_duplicidade` |
| POST | `/api/ia/recomendacao` | `{ recomendacao, modelo, tempo_ms, base_utilizada, uso_id }` |
| GET | `/api/ia/padroes` | `{ estatisticas, fatos, analise, interpretado, modelo, tempo_ms }` |
| POST | `/api/ia/importar` | `{ texto, auditoria_id }` → candidatos validados, descartados (com motivo) e `uso_id`; **nada é gravado** |
| POST | `/api/ia/importar/confirmar` | `{ auditoria_id, uso_id, achados[] }` → grava só os candidatos revisados, em transação, vinculados à auditoria |
| POST | `/api/ia/perguntar` | `{ pergunta }` → `{ resposta, modo, fontes[], ferramentas_executadas, modelo, tempo_ms }` |
| GET | `/api/ia/relatorio-auditoria/:id` | Resumo executivo: `{ fatos[], narrativa, gerada_por_ia, indicadores }` |
| GET | `/api/ia/qualidade` | **Somente admin**: aceitação por tipo, tempos, modelo atual e último benchmark |
| POST / GET | `/api/auditorias` | Criar / listar auditorias (filtros `status`, `orgao_id`, `q`) |
| GET | `/api/auditorias/responsaveis` | Usuários que podem ser responsáveis |
| GET / PUT / DELETE | `/api/auditorias/:id` | Detalhe com indicadores / editar (`versao`; transições de estado) / excluir (**admin**; desvincula os achados) |
| POST / DELETE | `/api/auditorias/:id/achados[/:achadoId]` | Vincular / desvincular achado (mesmo órgão, auditoria não encerrada) |
| GET | `/api/auditorias/:id/relatorio` e `/exportar.csv` | Dados do relatório imprimível / CSV dos achados da auditoria |
| POST | `/api/ia/uso/:id/resultado` | `{ resultado: "aceita" \| "descartada" }` |
| GET | `/api/ia/metricas` | Usos, tempo médio e taxa de aceitação |

Erros da IA: `503` (Ollama fora do ar/modelo ausente), `504` (tempo esgotado), `502` (resposta vazia ou inválida).

## 10. Estrutura de pastas

```
saac_aps/
├── README.md, PROGRESSO.md, docker-compose.yml, .env.docker.example
├── docker/                       # env-files dos modos ia e demonstração, configuração do nginx
├── .github/workflows/ci.yml      # npm ci + npm test no Node 22, e o teste de fumaça do Docker
├── docs/                         # DOCKER, MODELO_RELACIONAL, SPRINT_V/VI, VIDEO_SPRINT_V/VI, ENTREGA_SPRINT_V/VI, ROTEIRO_DEMO, prints
│   └── ia/                       # ARQUITETURA_IA, CRITERIOS_SEVERIDADE, dataset_severidade.json, AVALIACAO.md, avaliacao.json
├── scripts/                      # verificação do fluxo no navegador, scripts e teste de fumaça do Docker
├── backend/
│   ├── server.js                 # app Express (helmet, CORS, tratador global de erros); só escuta a porta se executado direto
│   ├── config.js                 # recusa iniciar sem JWT_SECRET forte
│   ├── db.js                     # SQLite, migrações idempotentes e views
│   ├── seed.js, demo.js, embeddings.js, Dockerfile
│   ├── middleware/               # auth.js (JWT, perfil, exigirAdmin), erros.js, limiteLogin.js, limiteTaxa.js
│   ├── routes/                   # auth, orgaos, achados, auditorias, planos, dashboard, ia, iaImportacao, iaPerguntas
│   ├── avaliar-ia.js             # benchmark manual da IA (npm run ia:avaliar)
│   ├── services/                 # classificador, importacao, perguntas, relatorioExecutivo, iaLocal, avaliacaoIA, qualidadeIA, regrasAuditoria, csv; regras.js, consultas.js, relogio.js, ia.js, padroes.js, filtroIA.js, auditoria.js, semelhantes.js, validacao.js, dominio.js, tempo.js
│   ├── memento/achado.js         # padrão Memento
│   └── tests/                    # node:test + servidor Ollama falso
└── frontend/
    ├── login, cadastro, dashboard, orgaos, orgao, achados, relatorio, auditorias, auditoria, auditoria-relatorio, importar, perguntar, qualidade-ia (.html)
    ├── css/style.css
    └── js/                       # config.js (helpers) + um script por tela
```

## 11. Regras de negócio

Os parâmetros ficam em um único objeto (`CONFIG`, em [backend/services/regras.js](backend/services/regras.js)). "Aberto" é o
achado em **Em aberto** ou **Em análise**. As datas seguem o fuso America/Fortaleza.

### Fluxo de status do achado

```mermaid
stateDiagram-v2
    [*] --> EmAberto
    EmAberto --> EmAnalise
    EmAnalise --> EmAberto
    EmAnalise --> Implementado : planos todos concluídos
    EmAnalise --> Rejeitado : justificativa
    Implementado --> EmAnalise : reabertura com motivo
    Rejeitado --> EmAnalise : reabertura com motivo
    state "Em aberto" as EmAberto
    state "Em análise" as EmAnalise
```

- Transição fora do diagrama → **409**, informando para onde é possível ir.
- Rejeitar e reabrir exigem motivo de **10 a 500 caracteres** (400 se faltar), gravado na auditoria.
- **Implementado** exige todos os planos de ação concluídos (409). Um achado sem planos pode ser implementado.
- Um achado novo começa em *Em aberto* ou *Em análise*.
- O **desfazer** volta ao estado anterior sem passar pelas transições, mas é recusado se recriaria um *Implementado* com planos pendentes.

### Prazo limite (SLA)

| Severidade | Crítico | Alto | Médio | Baixo |
|------------|---------|------|-------|-------|
| Dias a partir da abertura | 15 | 30 | 60 | 90 |

Se a severidade mudar, o prazo é recalculado **a partir da data de abertura**. Para achados abertos: *No prazo* (faltam mais
de 7 dias), *Vence em até 7 dias* (de 0 a 7) e *Atrasado* (prazo passou).

### Pontuação de risco (só achados abertos)

```
risco = peso × mínimo(2,0 ; 1 + 0,25 × outros achados abertos do mesmo órgão)
peso: Crítico 8 · Alto 5 · Médio 3 · Baixo 1
```

Exemplo: um *Crítico* em um órgão com outros 3 achados abertos tem risco 8 × 1,75 = **14**.

### Índice de conformidade do órgão (0 a 100)

```
índice = 100
         − 2 × soma dos pesos dos achados abertos
         − 5 × achados abertos atrasados
         − 10, se houver 3 ou mais achados não rejeitados (reincidência)
         + mínimo(20 ; 2 × achados implementados)
limitado ao intervalo de 0 a 100
```

**Baixo risco** ≥ 75 · **Médio risco** de 50 a 74 · **Alto risco** < 50. O ranking vai do maior para o menor índice. O cálculo
é feito em SQL e JavaScript, sem IA.

### Planos de ação

- Responsável e prazo obrigatórios; o prazo não pode ser anterior à criação do plano.
- *Vencido*: prazo passou e o plano não está *Concluído*.
- Progresso do achado = planos concluídos ÷ planos. Com 100%, a tela **sugere** avançar o status; nada muda sozinho.
- Planos de um achado *Implementado* ou *Rejeitado* ficam somente leitura (409) até a reabertura.

### Indicadores do dashboard

- **Taxa de resolução** = implementados ÷ (total − rejeitados).
- **Tempo médio de resolução** = média de dias entre a abertura e a marcação como *Implementado*.
- **Por mês:** achados abertos (criados) e resolvidos (implementados) em cada mês.

### Prazo sugerido por IA

O modelo recebe o título, a severidade e a descrição do plano e responde `{"dias": n}`. O sistema só aceita um inteiro entre
1 e o SLA da severidade; caso contrário usa o próprio SLA. A tela sempre mostra o aviso de revisão.

### Limites de entrada (validação central — `backend/services/validacao.js`)

| Campo | Regra |
|-------|-------|
| Título do achado | texto de 5 a 200 caracteres, em uma linha |
| Descrição | texto de 1 a 4.000 caracteres (não pode ser só espaços); aceita quebras de linha |
| Recomendação | até 2.000 caracteres (opcional) |
| Plano de ação | descrição de 5 a 2.000 caracteres, responsável de 3 a 120, prazo `AAAA-MM-DD` e status `Pendente`, `Em andamento` ou `Concluído` |
| Nome do usuário / do órgão | 3 a 120 / 3 a 150 caracteres |
| E-mail | até 254 caracteres, formato válido |
| Senha | 6 caracteres no mínimo e **72 bytes** no máximo (limite do bcrypt) |
| Busca (`q`) | até 100 caracteres |
| IDs e `orgao_id` | inteiros positivos (texto só com dígitos é aceito) |
| `pagina` / `limite` | inteiros positivos; `limite` acima de 100 é limitado a 100 |
| Corpo JSON | objeto de até 100 KB |

Caracteres de controle (ex.: NUL) são rejeitados. Qualquer entrada inválida responde **400** em JSON com uma mensagem em português;
erros inesperados respondem **500** com a mensagem genérica "Erro interno do servidor." (sem stack trace nem caminhos). Rotas inexistentes
respondem 404 em JSON. O servidor **não inicia sem `JWT_SECRET`**.

- Todo achado pertence a um órgão e registra quem o criou. Título com no mínimo 5 caracteres; recomendação com até 2000.
- Severidades: Crítico, Alto, Médio, Baixo. Status: Em aberto, Em análise, Implementado, Rejeitado.
- Órgão com achados **ativos** não pode ser excluído (`409`). Se **todos** os seus achados já estão excluídos logicamente, o órgão é removido de forma lógica: some das listas e do dashboard, não aceita novos achados, e os achados excluídos e a auditoria continuam preservados. Órgão sem nenhum achado é apagado de vez.
- Exclusão lógica: preenche `excluido_em`; o achado some de listagens, dashboard, CSV e IA, mas continua no banco; o vetor de embedding é apagado (e nunca é gravado depois da exclusão, mesmo que a geração ainda estivesse em andamento).
- Só o criador ou um `admin` edita, exclui e desfaz (`403` caso contrário).
- Cada edição grava um snapshot (Memento) e um registro de auditoria; criar, excluir e restaurar também são auditados.
- Qualquer resposta `401` limpa o token e leva ao login.
- **Edição concorrente:** cada achado tem uma `versao` (começa em 1 e sobe a cada alteração, inclusive *desfazer*). O formulário envia a versão que o usuário viu; se outra pessoa salvou antes, o `PUT` responde **409** ("alterado por outra pessoa…", com `versao_atual` e os dados atuais) e a tela oferece recarregar. Clientes de API que omitem `versao` continuam podendo editar (sem a proteção).
- **Horários:** o banco e a API trabalham em **UTC**; as telas (auditoria, histórico, órgãos, relatório) e a coluna "Criado em" do CSV usam o fuso **America/Fortaleza** (UTC-3).

## 12. Segurança

- **Segredo JWT obrigatório:** o servidor **não inicia** sem `JWT_SECRET`, e recusa valores de exemplo (os publicados em versões antigas, qualquer valor com "troque") e segredos com menos de 32 caracteres. O `docker-compose.yml` exige a variável (sem padrão).
- **Cadastro apenas com código de convite** (`CODIGO_CONVITE`, comparação em tempo constante); sem o código configurado, o cadastro fica desativado. O admin criado por `npm run seed` e os demais usuários fazem login normalmente.
- **Permissões:** achados — só o criador ou admin editam/excluem/desfazem; órgãos — só admin cria/edita/exclui (o frontend esconde os botões; o servidor responde 403).
- **Validação central de entrada** (tipos, tamanhos, IDs inteiros positivos, enums) e **tratador global de erros**: respostas sempre em JSON, 400 para entrada inválida e, para erros internos, apenas "Erro interno do servidor." — **sem stack trace nem caminhos de arquivo**.
- Senhas com **bcrypt** (custo 10, **assíncrono**), limitadas a 72 bytes; o seed também usa bcrypt.
- **helmet** (cabeçalhos HTTP) e **CORS** restrito a `CORS_ORIGIN`.
- **Limites de taxa (429 com mensagem clara e cabeçalho `Retry-After`)**: login por **IP + e-mail** (5 falhas em 15 min; um e-mail bloqueado não afeta os outros) com teto por IP; cadastro por IP (10/hora, incluindo convites errados);
  IA por usuário (10 gerações/min e 30 consultas de semelhantes/min). Os contadores ficam em memória e expiram sozinhos.
- **IA:** saída da recomendação filtrada (sem lei/artigo/decreto/números inventados), texto do usuário delimitado como dado nos prompts e sugestão sempre confirmada por uma pessoa (seção 5).
- Consultas SQL parametrizadas; o frontend escapa texto dinâmico antes de inserir no HTML (verificado inclusive para a saída da IA).

## 13. Limitações conhecidas

O resultado da auditoria final (bugs corrigidos e o que ficou como limitação) está em [docs/AUDITORIA_FINAL.md](docs/AUDITORIA_FINAL.md), seção "Estado após correções".

- **Desempenho com milhares de achados:** a pontuação de risco é calculada em SQL a cada listagem e o `node:sqlite` é síncrono. Com a demonstração (12 achados) tudo é instantâneo; com 5.000 achados a listagem por risco, a última página, o CSV e o dashboard levam de 0,4 a 1,4 s, e se quase todos forem do mesmo órgão a primeira página chega a cerca de 8 s, atrasando as demais requisições. Para volumes assim seria preciso materializar o risco (ver a auditoria final).
- A busca de achados ignora maiúsculas e acentos ("licitacao" acha "Licitação") a partir do Node 22.13; nas versões 22.5 a 22.12 ela volta a diferenciar acentos.
- A IA (modelo 3B) **pode errar e pode ser influenciada por instruções escondidas no texto do achado** (*prompt injection*): a delimitação do texto e os filtros reduzem o risco, mas a severidade sugerida ainda pode ser manipulada — por isso é só uma sugestão que o auditor confirma. Sempre revisar. A validação da análise de padrões é lexical (números, citações, vocabulário), não semântica; o modelo tende a repetir os fatos quase literalmente.
- A similaridade por embeddings tem "ruído de fundo": com o limiar padrão (0,80) ainda podem aparecer achados só vagamente relacionados; ajuste `SEMELHANTES_LIMIAR`. A busca compara com todos os vetores em JavaScript (adequado para até alguns milhares de achados).
- Os limites de taxa ficam **em memória**: reiniciam com o servidor e não são compartilhados entre instâncias; atrás de um proxy reverso é preciso definir `TRUST_PROXY` (senão todos os usuários aparecem com o IP do proxy).
- O token JWT fica no `localStorage` e não há *refresh token* nem revogação no "Sair": a sessão expira em 2 h.
- O cadastro por convite é um código único compartilhado; não há aprovação individual nem gestão de usuários pela interface. Qualquer usuário autenticado **lê** todos os achados e a auditoria.
- Dois perfis apenas (admin/auditor). A auditoria cobre achados, planos de ação e órgãos (não usuários).
- O SLA conta dias corridos (não dias úteis), e os parâmetros das regras são alterados no código, não pela interface. A data de resolução de achados implementados antes desta versão foi estimada pela última alteração.
- As regras de transição valem para a API; mudanças feitas direto no banco não passam por elas.
- Não há política de retenção nem exclusão/anonimização de usuários (direitos do titular — LGPD).
- A trava de conflito de edição depende de o cliente enviar `versao` (o frontend envia); a API aceita `PUT` sem ela. O *desfazer* não tem *refazer*, e achados excluídos não podem ser restaurados.
- Os testes de interface (`scripts/verificacao-sprint5.js`, Playwright/Chromium) são executados manualmente e não fazem parte do CI. O relatório depende de a análise de padrões ter sido gerada na mesma sessão do navegador.
- SQLite em arquivo único (uma instância); `node:sqlite` ainda é marcado como experimental pelo Node. Não há HTTPS embutido (use um proxy reverso em produção).
- Os cabeçalhos de segurança do frontend (CSP, X-Frame-Options) são definidos pelo nginx da imagem Docker, com `'unsafe-inline'` por causa dos `onclick` e `style` nas telas; no modo local (`python -m http.server`) não há esses cabeçalhos.
- Abrir os HTML direto do disco (`file://`) não funciona por causa do CORS restrito: sirva a pasta `frontend/`.
