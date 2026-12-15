# Entrega — Sprint VI (Funcionalidade de IA)

## Links

| Item | URL |
|------|-----|
| Repositório | https://github.com/gustavomaiaa/saac_aps |
| Sprint (milestone) | https://github.com/gustavomaiaa/saac_aps/milestone/5 |
| Funcionalidade de IA (detalhada) — Classificador de severidade com avaliação medida | https://github.com/gustavomaiaa/saac_aps/issues/38 |
| Funcionalidade de negócio (detalhada) — Auditorias | https://github.com/gustavomaiaa/saac_aps/issues/39 |
| Importar relatório de auditoria com IA | https://github.com/gustavomaiaa/saac_aps/issues/40 |
| Pergunte ao SAAC | https://github.com/gustavomaiaa/saac_aps/issues/41 |
| Resumo executivo da auditoria | https://github.com/gustavomaiaa/saac_aps/issues/42 |
| Tarefas de desenvolvimento | issues [#43 a #50](https://github.com/gustavomaiaa/saac_aps/milestone/5?closed=1) no milestone |
| Documento da sprint | https://github.com/gustavomaiaa/saac_aps/blob/main/docs/SPRINT_VI.md |
| Arquitetura e resultados da IA | https://github.com/gustavomaiaa/saac_aps/blob/main/docs/ia/ARQUITETURA_IA.md |
| Avaliação dos modelos | https://github.com/gustavomaiaa/saac_aps/blob/main/docs/ia/AVALIACAO.md |

## Comentário particular do Classroom (copiar e colar)

> Professor, segue a entrega da Sprint VI do SAAC — Sistema de Achados de Auditoria e Conformidade.
>
> Vídeo: **[COLE AQUI O LINK DO VÍDEO]**
>
> Repositório: https://github.com/gustavomaiaa/saac_aps
> Sprint (milestone): https://github.com/gustavomaiaa/saac_aps/milestone/5
> Funcionalidade de IA local (detalhada): https://github.com/gustavomaiaa/saac_aps/issues/38
> Funcionalidade de negócio (Auditorias): https://github.com/gustavomaiaa/saac_aps/issues/39
> Demais funcionalidades: Importar relatório #40, Pergunte ao SAAC #41, Resumo executivo #42
> Arquitetura da IA e resultados medidos: https://github.com/gustavomaiaa/saac_aps/blob/main/docs/ia/ARQUITETURA_IA.md

## O que entrou e o que não entrou

Entrou tudo o que foi planejado: **N** Auditorias, **A** classificador de severidade (modo `llm` padrão e modo `hibrido`) com avaliação, **B** importação de relatório, **C** Pergunte ao SAAC e **D** resumo executivo. Nada foi cortado.
Pontos que merecem atenção na apresentação (registrados com franqueza em `docs/ia/ARQUITETURA_IA.md`): o kNN sozinho acerta pouco (22,9%) e, neste dataset pequeno, o modo híbrido não superou o LLM puro. Por isso o padrão é `llama3.1:8b` em modo `llm` (79,2% de acurácia), com os achados parecidos como apoio; o código do híbrido foi mantido (`IA_MODO_SEVERIDADE=hibrido`).

## Antes de enviar

- [ ] Vídeo gravado com 4 a 10 minutos ([roteiro](VIDEO_SPRINT_VI.md)).
- [ ] Link do vídeo colado no comentário e testado em uma janela anônima.
- [ ] Milestone e issues abrindo sem login (o repositório é público).
- [ ] CI verde na `main` (selo no README).
