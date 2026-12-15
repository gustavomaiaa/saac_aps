# Roteiro do vídeo — Sprint VI (8 minutos)

Limite do professor: 4 a 10 minutos. Tempos abaixo somam cerca de 8 min.

## Antes de gravar

- [ ] Parar qualquer backend na porta 3000.
- [ ] Ollama no ar e **aquecido** (a primeira chamada carrega o modelo e é a lenta): `ollama run llama3.1:8b "responda ok"` e `ollama run nomic-embed-text "ok"`.
- [ ] `OLLAMA_MODEL=llama3.1:8b` (é o padrão do código e do `backend/.env` local).
- [ ] Terminal 1: `cd backend` → `npm run demo` → `npm run demo:start` (usa o `demo.db`; o `saac.db` não é tocado).
- [ ] Terminal 2: `cd frontend` → `python -m http.server 5500`.
- [ ] Abrir `http://localhost:5500/login.html` (usuário `admin@saac.demo` / `admin123`).
- [ ] Terminal 3, em `backend`, com `npm test` digitado (sem Enter).
- [ ] Zoom do navegador em 110–125%; notificações desligadas.
- [ ] Abas, nesta ordem: 1) [Milestone da Sprint VI](https://github.com/gustavomaiaa/saac_aps/milestones) 2) [docs/ia/ARQUITETURA_IA.md](https://github.com/gustavomaiaa/saac_aps/blob/main/docs/ia/ARQUITETURA_IA.md) 3) o sistema.
- [ ] Arquivos abertos no VS Code: `backend/services/iaLocal.js`, `backend/services/classificador.js`, `backend/services/perguntas.js`, `docs/ia/AVALIACAO.md`.
- [ ] Texto para colar em "Importar relatório": o conteúdo de `docs/ia/exemplo_relatorio.txt`.
- [ ] Textos prontos para a severidade:
  - Título: `Contrato assinado sem licitação`
  - Descrição: `Contrato de serviços firmado com dispensa de licitação indevida e sem fiscal designado.`
- [ ] Ensaiar uma vez (as respostas da IA variam um pouco; o importante é mostrar fontes, validação e revisão).

---

## 1. Abertura — 0:00 a 0:40

**Mostrar:** aba do milestone.

**Falar:** "Este é o SAAC, sistema de achados de auditoria. Na Sprint VI entreguei uma funcionalidade de **IA com modelos locais**, rodando no Ollama, sem nenhum serviço online, e uma funcionalidade de **negócio nova: Auditorias**. O princípio da IA é: a IA só interpreta, extrai ou redige; números e consultas vêm do código; tudo que a IA devolve é validado; e nada é gravado sem revisão humana."

## 2. Funcionalidade de negócio: Auditorias — 0:40 a 2:40

**Mostrar:** `Auditorias` → lista (3 auditorias de demonstração) → **Nova auditoria** → salvar → abrir.

**Falar:** "Uma auditoria agrupa os achados de um trabalho, com escopo, período, responsável e estado: Planejada, Em execução, Concluída ou Cancelada."

**Fazer:**
1. Criar a auditoria (órgão e responsável) e abrir o detalhe.
2. Clicar **Iniciar execução**; **Vincular achados** (só aparecem os do mesmo órgão).
3. Mostrar os indicadores (total, severidades, % resolvidos, atrasados, risco médio) e dizer: "calculados por SQL".
4. Tentar **Concluir**: bloqueado se houver achado Crítico em aberto sem plano de ação. "É uma regra de negócio, não da IA."
5. Abrir **Relatório para impressão**.

## 3. IA local e trava — 2:40 a 3:30

**Mostrar:** `backend/services/iaLocal.js` e, no terminal, `$env:OLLAMA_URL="http://exemplo.com"; npm start` (PowerShell; o servidor recusa iniciar).

**Falar:** "`OLLAMA_URL` só pode ser localhost, 127.0.0.1 ou host.docker.internal. Qualquer outro endereço faz o servidor se recusar a iniciar, e a checagem se repete a cada chamada; redirecionamentos são recusados. Tem teste automatizado."

## 4. Classificador de severidade e avaliação medida — 3:30 a 5:00

**Mostrar:** `Achados` → **Novo achado** → colar título e descrição → **Sugerir severidade com IA**.

**Falar:** "O modelo sugere a severidade em JSON com esquema, validado em código. Ao lado, um kNN por embeddings mostra os achados já classificados mais parecidos, como **apoio**, com link: eles não influenciam a decisão. Existe também um modo híbrido, configurável por `IA_MODO_SEVERIDADE`, em que os vizinhos entram no prompt e o código calcula a confiança."

**Mostrar:** `docs/ia/AVALIACAO.md` (tabela).

**Falar:** "Medi com 48 achados rotulados, leave-one-out, três modelos: llama3.2:3b, llama3.1:8b e qwen2.5:7b. O melhor resultado foi o llama3.1:8b em LLM puro, com 79,2% de acurácia, e esse é o padrão. O híbrido não superou o LLM puro em nenhum modelo, e o kNN sozinho acerta só 22,9%: embeddings capturam o assunto, não a gravidade. Por isso o padrão é o LLM puro e o kNN ficou como apoio; o código do híbrido foi mantido para reavaliar com dados reais. A limitação do dataset está registrada na documentação."

## 5. Importar relatório — 5:00 a 6:10

**Mostrar:** `Importar relatório` → escolher a auditoria → colar o texto → **Analisar com IA** → tela de revisão.

**Atenção ao tempo:** a análise leva cerca de 30 s por bloco de ~2.000 caracteres (o relatório de exemplo, com 2 blocos, levou 63 s). Se quiser encurtar no vídeo, grave com `OLLAMA_MODEL=llama3.2:3b` ou corte a espera na edição.

**Falar:** "A IA lê o relatório em blocos e propõe candidatos a achado. Cada um traz o **trecho de origem**; o código confere se o trecho existe literalmente no texto e descarta números ou leis que não estão no relatório. **Nada foi gravado.** Eu reviso, edito, desmarco e só então confirmo; a gravação é uma transação."

**Fazer:** editar um título, desmarcar um, **Gravar**; abrir a auditoria e mostrar os achados vinculados.

## 6. Pergunte ao SAAC e resumo executivo — 6:10 a 7:20

**Mostrar:** `Pergunte ao SAAC` → clicar "Quantos achados críticos estão em aberto?" → abrir **Fontes e consultas executadas**.

**Falar:** "A IA só escolhe ferramentas de uma lista fixa; não escreve SQL. O número vem do banco e a resposta só vale se citar fontes que existem. Pergunta fora do tema é recusada." Digitar `Qual a melhor receita de bolo?` → recusa.

**Mostrar:** na auditoria, **Relatório executivo (IA)** → resumo com fatos numerados.

**Falar:** "Os fatos são de SQL; a IA escreve quatro frases citando os fatos; se reprovada na validação, entra um texto fixo."

## 7. Qualidade, testes e fechamento — 7:20 a 8:00

**Mostrar:** `Qualidade da IA` (admin) → aceitação por tipo, tempos, último benchmark. Depois o terminal: **Enter** no `npm test`.

**Falar:** "Os testes usam banco temporário e um servidor Ollama falso; só o script manual de benchmark usa o modelo real. São 340 testes passando e o CI no GitHub está verde. No GitHub, a sprint tem milestone, uma issue de feature por funcionalidade e issues de tarefa. Obrigado."

---

## Se der errado

- **IA lenta na primeira chamada:** é a carga do modelo; reabra o assunto depois do aquecimento ou corte na edição.
- **Resposta da IA diferente da esperada:** diga "as respostas variam; por isso há validação e revisão" e siga.
- **Ollama fora do ar:** mostre a mensagem "IA local indisponível" e que o resto do sistema segue funcionando.
