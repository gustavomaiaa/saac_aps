# Sprint V — Funcionalidade de Negócio

## Sprint Goal

Entregar três funcionalidades de negócio completas — **Órgãos**, **Achados** e **Planos de ação** —, com tela, API e
banco de dados, relacionadas entre si, para que o auditor registre um problema, planeje a correção e acompanhe o
resultado com rastreabilidade.

Modelo de dados: [MODELO_RELACIONAL.md](MODELO_RELACIONAL.md). Relação: `orgaos 1—N achados 1—N planos_acao`.

---

## F1 — Gestão de Órgãos

**User story:** Como **administrador**, quero **cadastrar e manter os órgãos auditados**, para **que cada achado seja
registrado contra uma entidade correta e atualizada**.

**Critérios de aceite**

- **F1.CA1** — Cadastrar um órgão com nome (3 a 150 caracteres) e tipo válido; dados inválidos são recusados (400).
- **F1.CA2** — Listar os órgãos com a quantidade de achados ativos de cada um e consultar um órgão.
- **F1.CA3** — Editar o nome e o tipo de um órgão.
- **F1.CA4** — Excluir um órgão sem achados; com achado ativo a exclusão é bloqueada (409); com achados apenas excluídos, a remoção é lógica.
- **F1.CA5** — Só o administrador cria, edita e exclui (auditor recebe 403, sem login 401); qualquer usuário logado consulta.
- **F1.CA6** — Criação, edição e exclusão ficam registradas na trilha de auditoria.
- **F1.CA7** — Cada órgão tem um índice de conformidade calculado por SQL/serviço (sem IA) a partir dos achados abertos, atrasos, reincidência e resolvidos.
- **F1.CA8** — O índice vai de 0 a 100 e classifica o órgão em Baixo, Médio ou Alto risco.
- **F1.CA9** — Há um ranking e uma tela de detalhe do órgão com indicadores, achados abertos e linha do tempo.

**Regras de negócio:** nome e tipo obrigatórios; tipos permitidos: Prefeitura, Secretaria, Autarquia, Câmara Municipal e
Fundação; não se apaga um órgão que ainda tem achados ativos; índice de conformidade e classificação de risco.

**Endpoints:** `POST /api/orgaos` · `GET /api/orgaos` · `GET /api/orgaos/:id` · `PUT /api/orgaos/:id` · `DELETE /api/orgaos/:id` ·
`GET /api/orgaos/ranking` · `GET /api/orgaos/:id/detalhe`

**Telas:** `frontend/orgaos.html` (lista com índice, formulário de cadastro/edição e confirmação de exclusão) e
`frontend/orgao.html` (indicadores, achados abertos e linha do tempo).

---

## F2 — Gestão de Achados

**User story:** Como **auditor**, quero **registrar e acompanhar os achados de cada órgão**, para **tratar as não
conformidades com rastreabilidade**.

**Critérios de aceite**

- **F2.CA1** — Cadastrar um achado com título, descrição, severidade e órgão; o status inicial é "Em aberto"; dados inválidos são recusados (400).
- **F2.CA2** — Um achado só existe ligado a um órgão existente (400 na API e chave estrangeira no banco).
- **F2.CA3** — Listar com filtros por órgão, severidade e status, busca textual e paginação, e consultar um achado.
- **F2.CA4** — Editar um achado; se outra pessoa editou antes, a versão antiga é recusada (409).
- **F2.CA5** — Excluir é lógico: o achado some das listas, mas o registro é preservado.
- **F2.CA6** — Só o autor do achado ou um administrador edita e exclui (403 para os demais).
- **F2.CA7** — Criar, editar e excluir ficam na auditoria, e a última edição pode ser desfeita.
- **F2.CA8** — Só são aceitas as transições Em aberto → Em análise; Em análise → Implementado, Rejeitado ou Em aberto; Implementado ou Rejeitado → Em análise. As demais recebem 409 informando o que é permitido.
- **F2.CA9** — Um achado novo só começa como "Em aberto" ou "Em análise".
- **F2.CA10** — Rejeitar e reabrir exigem motivo de 10 a 500 caracteres, registrado na auditoria.
- **F2.CA11** — "Implementado" é bloqueado (409) enquanto houver plano não concluído; sem planos é permitido.
- **F2.CA12** — O desfazer (Memento) continua funcionando, restaura a data de resolução e não recria um "Implementado" com planos pendentes.
- **F2.CA13** — O prazo limite é calculado pela severidade (Crítico 15, Alto 30, Médio 60, Baixo 90 dias) a partir da abertura.
- **F2.CA14** — A lista e o detalhe mostram "No prazo", "Vence em até 7 dias" ou "Atrasado", há filtro de atrasados e o relatório informa os dias de atraso.
- **F2.CA15** — A pontuação de risco dos achados abertos permite ordenar do maior para o menor risco.
- **F2.CA16** — O dashboard mostra atrasados, taxa de resolução, tempo médio de resolução, planos vencidos e abertos x resolvidos por mês.

**Regras de negócio:** severidades Crítico, Alto, Médio e Baixo; status Em aberto, Em análise, Implementado e Rejeitado com
máquina de estados; SLA por severidade; pontuação de risco; histórico de versões pelo padrão Memento; a IA local apenas
sugere. Fórmulas no [README](../README.md#11-regras-de-negócio).

**Endpoints:** `POST/GET /api/achados` · `GET/PUT/DELETE /api/achados/:id` · `GET /api/achados/:id/auditoria` ·
`GET /api/achados/:id/historico` · `POST /api/achados/:id/desfazer` · `GET /api/achados/exportar.csv`

**Tela:** `frontend/achados.html` (lista com filtros e paginação; detalhe com as abas Dados, Planos de ação e Histórico de auditoria).

---

## F3 — Planos de ação

**User story:** Como **auditor**, quero **cadastrar planos de ação com responsável e prazo para cada achado**, para
**acompanhar a correção até o fim**.

**Critérios de aceite**

- **F3.CA1** — Criar um plano ligado a um achado, com descrição, responsável e prazo obrigatórios; o status inicial é "Pendente".
- **F3.CA2** — Não existe plano sem achado: achado inexistente ou excluído responde 404, e o banco impede registros órfãos.
- **F3.CA3** — Listar os planos de um achado e consultar um plano.
- **F3.CA4** — Editar descrição, responsável, prazo e status; versão antiga é recusada (409).
- **F3.CA5** — Excluir é lógico: o plano some da lista, mas o registro é preservado.
- **F3.CA6** — Só o autor do achado ou um administrador altera os planos (403 para os demais).
- **F3.CA7** — Criar, editar e excluir planos aparece na trilha de auditoria do achado.
- **F3.CA8** — Entradas inválidas (descrição curta, data inexistente, status desconhecido) são recusadas (400).
- **F3.CA9** — O prazo não pode ser anterior à criação do plano.
- **F3.CA10** — Plano vencido (prazo passado e não concluído) é destacado.
- **F3.CA11** — A lista e o detalhe mostram o progresso do achado (% de planos concluídos); com todos concluídos o sistema sugere Implementado, sem forçar.
- **F3.CA12** — Planos de um achado encerrado são somente leitura (409): é preciso reabrir o achado.
- **F3.CA13** — A IA sugere o prazo do plano, mas o código só aceita o que cabe no SLA da severidade (senão usa o padrão) e mostra o aviso de revisão.

**Regras de negócio:** status Pendente, Em andamento e Concluído; responsável e prazo obrigatórios; vencimento e
progresso; achado encerrado não muda planos; a recomendação aceita da IA pode virar plano, com o texto editável antes de
salvar.

**Endpoints:** `GET/POST /api/achados/:id/planos` · `GET/PUT/DELETE /api/planos/:id` · `POST /api/ia/prazo-plano`

**Tela:** aba **Planos de ação** no detalhe do achado (`frontend/achados.html` + `frontend/js/planos.js`) e botão
**Salvar como plano de ação** ao aceitar a recomendação da IA.

---

## Rastreabilidade: critério → teste

Os testes ficam em `backend/tests/` e rodam no CI (`npm test`). O ID do critério é o início do nome do teste.

| Critério | Teste automatizado |
|----------|--------------------|
| F1.CA1 | `aceitacao-sprint5.test.js`: cadastrar órgão com nome e tipo válidos; inválidos recebem 400 |
| F1.CA2 | `aceitacao-sprint5.test.js`: listar com a quantidade de achados ativos e consultar um órgão |
| F1.CA3 | `aceitacao-sprint5.test.js`: editar nome e tipo |
| F1.CA4 | `aceitacao-sprint5.test.js`: exclusão: livre sem achados, 409 com achado ativo, lógica com achados excluídos |
| F1.CA5 | `aceitacao-sprint5.test.js`: só o admin altera órgãos; auditor 403, sem login 401, leitura liberada |
| F1.CA6 | `aceitacao-sprint5.test.js`: criar, editar e excluir órgão ficam na auditoria |
| F1.CA7 | `regras-orgaos-planos.test.js`: índice de conformidade com dados conhecidos: abertos, atrasos, reincidência e bônus |
| F1.CA8 | `regras-orgaos-planos.test.js`: o índice fica entre 0 e 100 e define a classe de risco |
| F1.CA9 | `regras-orgaos-planos.test.js`: ranking e detalhe do órgão com achados abertos por risco e linha do tempo |
| F2.CA1 | `aceitacao-sprint5.test.js`: cadastrar achado nasce "Em aberto"; dados inválidos recebem 400 |
| F2.CA2 | `aceitacao-sprint5.test.js`: achado exige órgão existente (API e chave estrangeira) |
| F2.CA3 | `aceitacao-sprint5.test.js`: filtros por órgão, severidade e status, busca, paginação e consulta |
| F2.CA4 | `aceitacao-sprint5.test.js`: editar achado; versão antiga recebe 409 |
| F2.CA5 | `aceitacao-sprint5.test.js`: exclusão lógica: some das listas e o registro é preservado |
| F2.CA6 | `aceitacao-sprint5.test.js`: só o autor ou o admin editam e excluem |
| F2.CA7 | `aceitacao-sprint5.test.js`: auditoria das ações e desfazer a última edição |
| F2.CA8 | `regras-achados.test.js`: só as transições previstas são aceitas; as demais recebem 409 com a lista do que é permitido |
| F2.CA9 | `regras-achados.test.js`: achado novo não nasce encerrado |
| F2.CA10 | `regras-achados.test.js`: rejeitar e reabrir exigem motivo de 10 a 500 caracteres, que fica na auditoria |
| F2.CA11 | `regras-achados.test.js`: Implementado só com todos os planos concluídos (sem planos é permitido) |
| F2.CA12 | `regras-achados.test.js`: desfazer continua funcionando com a máquina de estados e restaura a data de resolução |
| F2.CA13 | `regras-achados.test.js`: prazo limite por severidade (15, 30, 60 e 90 dias), recalculado se a severidade mudar |
| F2.CA14 | `regras-achados.test.js`: indicador de prazo nas fronteiras de 7 dias e atraso, com filtro de atrasados |
| F2.CA15 | `regras-achados.test.js`: pontuação de risco: peso da severidade vezes o agravante de outros achados abertos, com teto 2,0 |
| F2.CA16 | `regras-dashboard.test.js`: dashboard: atrasados, taxa de resolução, tempo médio, planos vencidos e abertos x resolvidos por mês |
| F3.CA1 | `aceitacao-sprint5.test.js`: criar plano com campos obrigatórios; nasce "Pendente" |
| F3.CA2 | `aceitacao-sprint5.test.js`: não existe plano sem achado (404 na API e FK no banco) |
| F3.CA3 | `aceitacao-sprint5.test.js`: listar os planos do achado e consultar um plano |
| F3.CA4 | `aceitacao-sprint5.test.js`: editar plano; versão antiga recebe 409 |
| F3.CA5 | `aceitacao-sprint5.test.js`: exclusão lógica do plano |
| F3.CA6 | `aceitacao-sprint5.test.js`: só o autor do achado ou o admin alteram os planos |
| F3.CA7 | `aceitacao-sprint5.test.js`: ações nos planos aparecem na auditoria do achado |
| F3.CA8 | `aceitacao-sprint5.test.js`: entradas inválidas recebem 400 |
| F3.CA9 | `regras-orgaos-planos.test.js`: o prazo do plano não pode ser anterior à criação do plano |
| F3.CA10 | `regras-orgaos-planos.test.js`: plano vencido é destacado; concluído nunca vence |
| F3.CA11 | `regras-orgaos-planos.test.js`: progresso do achado na lista e no detalhe, e sugestão (sem forçar) de Implementado |
| F3.CA12 | `regras-orgaos-planos.test.js`: achado encerrado precisa ser reaberto para mudar os planos |
| F3.CA13 | `regras-orgaos-planos.test.js`: a IA sugere o prazo, mas o código só aceita o que cabe no SLA, sempre com aviso |
