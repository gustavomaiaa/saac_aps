# Roteiro do vídeo — Sprint V (8 minutos)

Limite do professor: 5 a 10 minutos.

## Antes de gravar

- [ ] Parar qualquer backend que esteja na porta 3000.
- [ ] Terminal 1: `cd backend` → `npm run demo` → `npm run demo:start` (usa o `demo.db`; o `saac.db` não é tocado).
- [ ] Terminal 2: `cd frontend` → `python -m http.server 5500`.
- [ ] Abrir `http://localhost:5500/login.html` e deixar na tela de login.
- [ ] Ollama no ar e aquecido: `ollama run llama3.2:3b "responda ok"` (a primeira chamada é a lenta).
- [ ] Terminal 3, em `backend`, com `npm test` já digitado (sem Enter).
- [ ] Zoom do navegador em 110–125% e fonte do VS Code aumentada.
- [ ] Notificações desligadas; fechar abas e programas com dados pessoais.
- [ ] Abas abertas, nesta ordem:
  1. [Milestone](https://github.com/gustavomaiaa/saac_aps/milestone/4)
  2. [docs/MODELO_RELACIONAL.md no GitHub](https://github.com/gustavomaiaa/saac_aps/blob/main/docs/MODELO_RELACIONAL.md)
  3. o sistema (login)
- [ ] Arquivos abertos no VS Code: `backend/routes/achados.js`, `backend/services/validacao.js`,
      `backend/services/regras.js`, `backend/db.js`, `backend/tests/regras-achados.test.js`.
- [ ] Textos prontos para colar:
  - Órgão: `Secretaria de Educação`
  - Título: `Merenda sem controle de estoque`
  - Descrição: `Não há registro de entrada e saída dos itens da merenda escolar.`
  - Plano 1: `Implantar planilha de controle de estoque` — `Maria Silva`
  - Plano 2: `Treinar as merendeiras no registro diário` — `João Pereira`

---

## 1. Abertura — 0:00 a 0:30

**Mostrar:** aba do milestone.

**Falar:** "Este é o SAAC, Sistema de Achados de Auditoria e Conformidade. Um auditor registra um problema encontrado em um
órgão público, planeja a correção e acompanha até o fim. Na Sprint V entreguei três funcionalidades com tela, API e banco:
Órgãos, Achados e Planos de ação."

## 2. Modelo de dados — 0:30 a 2:30

**Mostrar:** aba do modelo relacional, no diagrama.

| Tempo | Apontar | Falar |
|-------|---------|-------|
| 0:30 | o diagrama inteiro | "São 8 tabelas em SQLite." |
| 0:45 | `orgaos` → `achados` → `planos_acao` | "O centro é a cadeia: um órgão tem vários achados, e um achado tem vários planos de ação. São relações 1 para N com chave estrangeira." |
| 1:10 | `usuarios` | "O usuário é o autor dos achados; só o autor ou o administrador alteram." |
| 1:25 | `achados_historico`, `auditoria` | "O histórico guarda o estado anterior para desfazer; a auditoria registra quem fez o quê, com a justificativa." |
| 1:45 | `ia_uso`, `achados_embedding` | "Registro de uso da IA local e o vetor usado para achar duplicidades." |
| 2:00 | dicionário de `achados` | "Cada entidade tem mais de três campos. Aqui estão severidade, status, prazo limite e versão." |
| 2:15 | regras de integridade | "Chaves estrangeiras ativas, valores permitidos garantidos no banco e exclusão lógica. Um teste compara este documento com o banco real." |

## 3. Código e testes — 2:30 a 4:30

Funcionalidade escolhida: editar um achado.

| Tempo | Mostrar | Falar |
|-------|---------|-------|
| 2:30 | `routes/achados.js`, `router.put` (linha 173) | "A rota autentica, valida a entrada, confere a permissão e a versão, para duas pessoas não se sobrescreverem." |
| 2:55 | `services/validacao.js`, `validarAchado` (linha 128) | "A validação fica em um só lugar: tipos, tamanhos e valores permitidos." |
| 3:10 | `services/regras.js`, `CONFIG` e `TRANSICOES` (linhas 6 e 23) | "As regras de negócio estão separadas: prazo por severidade, pesos de risco e quais mudanças de status são permitidas." |
| 3:30 | `routes/achados.js`, `validarTransicao` até a auditoria (linhas 198 a 215) | "Se a transição for válida, guardo o estado anterior (padrão Memento), atualizo e registro na auditoria, em uma transação." |
| 3:50 | `db.js`, tabelas `achados` e `planos_acao` (linhas 48 e 180) | "O banco cria as tabelas e migra um banco antigo sem perder dados." |
| 4:05 | `tests/regras-achados.test.js`, F2.CA8 (linha 36) | "Cada critério de aceite tem um teste com o mesmo código." |
| 4:15 | terminal 3: Enter em `npm test` | "São 206 testes, que também rodam no GitHub a cada envio." |

## 4. Demonstração — 4:30 a 7:30

### 4.1 Órgãos — 4:30 a 5:10

1. Login com `admin@saac.demo` / `admin123` → menu **Órgãos**.
2. **+ Novo Órgão** → `Secretaria de Educação`, tipo Secretaria → **Salvar** *(criar)*.
3. **Editar** → trocar para `Secretaria Municipal de Educação` → **Salvar** *(editar)*.
4. **Excluir** a Prefeitura → mostrar o bloqueio "existem 5 achado(s)" → **Cancelar**.
5. **Ordenar → Ranking de conformidade** *(consultar)*: apontar alto, médio e baixo risco.

### 4.2 Achados — 5:10 a 6:00

1. Menu **Achados** → **Ordenar → Maior risco primeiro** → **Filtrar**; marcar **Só atrasados** → **Filtrar** → **Limpar**.
2. **+ Novo Achado** → colar título e descrição, órgão Educação, severidade **Alto** → **Salvar** *(criar)*.
   Apontar o prazo (30 dias) e o risco.
3. **Editar** → status **Implementado** → **Salvar** → mostrar "Transição inválida".
4. Status **Em análise** → **Salvar** *(editar)*.

### 4.3 Planos de ação — 6:00 a 7:05

1. Botão **Planos** do achado.
2. Colar o plano 1 e o responsável → **Sugerir prazo com IA** → apontar o aviso de revisão → **Salvar plano** *(criar)*.
3. Criar o plano 2 escolhendo uma data daqui a 15 dias.
4. Aba **Dados** → status **Implementado** → **Salvar** → mostrar o bloqueio por planos pendentes → voltar para **Em análise**.
5. Aba **Planos de ação** → **Editar** cada plano → status **Concluído** → **Salvar plano** *(editar)*.
6. Apontar o progresso 100% e a sugestão → **Mover para Implementado**.
7. Aba **Dados** → **Desfazer última edição** (volta para Em análise).
8. Aba **Planos de ação** → **Excluir** um plano → **Confirmar exclusão** *(excluir)*.
9. Aba **Histórico de auditoria**: quem fez o quê.

### 4.4 Excluir achado e visão geral — 7:05 a 7:30

1. Fechar → **Excluir** o achado criado → confirmar *(exclusão lógica)*.
2. Menu **Órgãos** → **Excluir** a Secretaria Municipal de Educação (agora sem achados ativos).
3. Clicar no nome da **Prefeitura**: índice, cálculo, achados abertos e linha do tempo.
4. Menu **Dashboard**: atrasados, taxa de resolução, planos vencidos e o gráfico por mês.

## 5. Encerramento — 7:30 a 8:00

**Falar:** "Resumindo: três funcionalidades relacionadas, com CRUD completo, regras de negócio no servidor, rastreabilidade
e testes automatizados. A IA roda localmente e só sugere: quem decide é o auditor. O código, a sprint e as issues estão no
GitHub. Obrigado."

---

## Se algo der errado durante a gravação

- **IA indisponível ou lenta:** escolha o prazo manualmente e diga que a IA é opcional; o sistema funciona sem ela.
- **Dados bagunçados de um ensaio:** pare o `demo:start`, rode `npm run demo` e `npm run demo:start` de novo.
- **Passou de 10 minutos:** corte o item 4.1.4 e o 4.4.3.
