# Critérios de severidade dos achados

Estes critérios orientam o auditor **e** o classificador de IA do SAAC (`POST /api/ia/severidade`). Eles estão
resumidos no prompt do modelo em [backend/services/criteriosSeveridade.js](../../backend/services/criteriosSeveridade.js)
(um teste confere que os cinco critérios aparecem aqui e no prompt).

## Os cinco critérios

| # | Critério | Pergunta que o auditor se faz |
|---|----------|-------------------------------|
| 1 | **Valor envolvido** | Quanto dinheiro público está em jogo? Quanto maior e mais relevante para o orçamento do órgão, maior a severidade. |
| 2 | **Indício de dolo** | Há sinal de intenção, fraude, direcionamento, conluio ou ocultação — e não apenas erro ou desorganização? |
| 3 | **Risco ao erário** | Existe possibilidade real de prejuízo financeiro, desvio, pagamento indevido ou perda de recursos? |
| 4 | **Reincidência** | O problema se repete, já foi apontado antes ou é sistemático? |
| 5 | **Impacto ao cidadão** | O serviço prestado à população é afetado? Há risco à saúde, à segurança ou a direitos? |

## Níveis

| Severidade | Quando usar | Prazo (SLA) |
|------------|-------------|-------------|
| **Crítico** | Vários critérios graves ao mesmo tempo (valor alto, indício de dolo, risco concreto ao erário ou dano direto ao cidadão). Exige ação imediata. | 15 dias |
| **Alto** | Falha relevante de controle com risco claro ao erário ou ao serviço, **sem** indício evidente de dolo. | 30 dias |
| **Médio** | Falha de controle com impacto moderado ou localizado, risco financeiro limitado, sem dano direto ao cidadão. | 60 dias |
| **Baixo** | Falha formal, documental ou de baixo impacto, sem prejuízo financeiro nem efeito sobre o cidadão. | 90 dias |

## Regras práticas

- **Dolo ou dano direto ao cidadão puxa para cima:** direcionamento de licitação, pagamento sem prestação do serviço
  ou falta de medicamento essencial tendem a Crítico mesmo com valor moderado.
- **Erro sem prejuízo puxa para baixo:** documento sem assinatura, relatório atrasado ou publicação desatualizada são
  Baixo, salvo se forem sistemáticos (reincidência) ou esconderem outro problema.
- **Reincidência sobe um nível** quando o mesmo órgão já teve o problema apontado e não corrigiu.
- Em caso de dúvida entre dois níveis, o auditor decide: a IA **apenas sugere** e a sugestão é sempre revisada.

## Como a IA usa estes critérios

1. O texto do achado vira um embedding e os **5 achados já classificados mais parecidos** são buscados (kNN).
2. O modelo recebe estes critérios e os 5 vizinhos como exemplos de calibragem e responde `{severidade, justificativa, confianca}`
   em JSON Schema.
3. O código valida a resposta, compara com o **voto ponderado** dos vizinhos e define a confiança final:
   **alta** se concordam, **baixa (com alerta)** se divergem.

Veja a medição de acurácia em [AVALIACAO.md](AVALIACAO.md) e o desenho completo em [ARQUITETURA_IA.md](ARQUITETURA_IA.md).
