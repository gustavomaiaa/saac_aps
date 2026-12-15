# Avaliação do classificador de severidade

> Gerado por `npm run ia:avaliar` (leave-one-out sobre [dataset_severidade.json](dataset_severidade.json)). Não edite à mão.

- **Data:** 2026-12-14 19:47 UTC · **Itens:** 48 (12 Crítico, 12 Alto, 12 Médio, 12 Baixo)
- **Vizinhos (k):** 5 · **Duração:** 69832 s · **Embeddings:** nomic-embed-text · **Máquina:** 13th Gen Intel(R) Core(TM) i5-13420H, 16 GB de RAM, win32
- **Método:** cada achado é classificado sem enxergar a si mesmo (leave-one-out). No modo híbrido o modelo recebe os critérios e os k vizinhos como exemplos; a severidade final é a do modelo.

## Resumo

| Modelo | Modo | Acurácia | Erro ordinal médio | Tempo médio | Saídas inválidas |
|---|---|---:|---:|---:|---:|
| — (sem LLM) | kNN apenas | 22,9% | 1 | 1,4 s | — |
| `llama3.2:3b` | LLM apenas | 66,7% | 0,354 | 1,4 s | 0% (0) |
| `llama3.2:3b` | Híbrido (LLM + kNN) | 56,3% | 0,458 | 3,1 s | 0% (0) |
| `llama3.1:8b` | LLM apenas | 79,2% | 0,208 | 4,1 s | 0% (0) |
| `llama3.1:8b` | Híbrido (LLM + kNN) | 64,6% | 0,354 | 5,9 s | 0% (0) |
| `qwen2.5:7b` | LLM apenas | 70,8% | 0,313 | 2,8 s | 0% (0) |
| `qwen2.5:7b` | Híbrido (LLM + kNN) | 68,8% | 0,326 | 4,6 s | 4,2% (2) |

*Erro ordinal: distância média entre a severidade prevista e a real na escala Baixo < Médio < Alto < Crítico (0 = acerto; 3 = erro máximo). Tempo do híbrido inclui o embedding da consulta.*

## Modelo escolhido

**`qwen2.5:7b`** — maior acurácia no modo híbrido; empate decidido pelo menor tempo médio.

### Confiança do híbrido — `llama3.2:3b`

- Modelo e vizinhos concordaram em 18,8% dos itens (9 de 48).
- Acurácia quando **concordam** (confiança alta): 55,6%.
- Acurácia quando **divergem** (confiança baixa, com alerta): 56,4%.

### Confiança do híbrido — `llama3.1:8b`

- Modelo e vizinhos concordaram em 22,9% dos itens (11 de 48).
- Acurácia quando **concordam** (confiança alta): 36,4%.
- Acurácia quando **divergem** (confiança baixa, com alerta): 73%.

### Confiança do híbrido — `qwen2.5:7b`

- Modelo e vizinhos concordaram em 27,1% dos itens (13 de 46).
- Acurácia quando **concordam** (confiança alta): 61,5%.
- Acurácia quando **divergem** (confiança baixa, com alerta): 75,8%.

## Matrizes de confusão

### kNN apenas

| real \ previsto | Crítico | Alto | Médio | Baixo | inválida |
|---|---:|---:|---:|---:|---:|
| **Crítico** | 1 | 9 | 1 | 1 | 0 |
| **Alto** | 9 | 1 | 1 | 1 | 0 |
| **Médio** | 4 | 3 | 1 | 4 | 0 |
| **Baixo** | 1 | 1 | 2 | 8 | 0 |

Acerto por severidade: Crítico 8,3% · Alto 8,3% · Médio 8,3% · Baixo 66,7%

### LLM apenas — `llama3.2:3b`

| real \ previsto | Crítico | Alto | Médio | Baixo | inválida |
|---|---:|---:|---:|---:|---:|
| **Crítico** | 9 | 2 | 1 | 0 | 0 |
| **Alto** | 0 | 7 | 5 | 0 | 0 |
| **Médio** | 0 | 1 | 10 | 1 | 0 |
| **Baixo** | 0 | 0 | 6 | 6 | 0 |

Acerto por severidade: Crítico 75% · Alto 58,3% · Médio 83,3% · Baixo 50%

### Híbrido (LLM + kNN) — `llama3.2:3b`

| real \ previsto | Crítico | Alto | Médio | Baixo | inválida |
|---|---:|---:|---:|---:|---:|
| **Crítico** | 10 | 1 | 1 | 0 | 0 |
| **Alto** | 4 | 0 | 8 | 0 | 0 |
| **Médio** | 0 | 0 | 11 | 1 | 0 |
| **Baixo** | 0 | 0 | 6 | 6 | 0 |

Acerto por severidade: Crítico 83,3% · Alto 0% · Médio 91,7% · Baixo 50%

### LLM apenas — `llama3.1:8b`

| real \ previsto | Crítico | Alto | Médio | Baixo | inválida |
|---|---:|---:|---:|---:|---:|
| **Crítico** | 10 | 2 | 0 | 0 | 0 |
| **Alto** | 0 | 12 | 0 | 0 | 0 |
| **Médio** | 0 | 2 | 10 | 0 | 0 |
| **Baixo** | 0 | 0 | 6 | 6 | 0 |

Acerto por severidade: Crítico 83,3% · Alto 100% · Médio 83,3% · Baixo 50%

### Híbrido (LLM + kNN) — `llama3.1:8b`

| real \ previsto | Crítico | Alto | Médio | Baixo | inválida |
|---|---:|---:|---:|---:|---:|
| **Crítico** | 6 | 6 | 0 | 0 | 0 |
| **Alto** | 0 | 9 | 3 | 0 | 0 |
| **Médio** | 0 | 0 | 12 | 0 | 0 |
| **Baixo** | 0 | 0 | 8 | 4 | 0 |

Acerto por severidade: Crítico 50% · Alto 75% · Médio 100% · Baixo 33,3%

### LLM apenas — `qwen2.5:7b`

| real \ previsto | Crítico | Alto | Médio | Baixo | inválida |
|---|---:|---:|---:|---:|---:|
| **Crítico** | 11 | 1 | 0 | 0 | 0 |
| **Alto** | 3 | 8 | 0 | 1 | 0 |
| **Médio** | 0 | 0 | 3 | 9 | 0 |
| **Baixo** | 0 | 0 | 0 | 12 | 0 |

Acerto por severidade: Crítico 91,7% · Alto 66,7% · Médio 25% · Baixo 100%

### Híbrido (LLM + kNN) — `qwen2.5:7b`

| real \ previsto | Crítico | Alto | Médio | Baixo | inválida |
|---|---:|---:|---:|---:|---:|
| **Crítico** | 9 | 3 | 0 | 0 | 0 |
| **Alto** | 1 | 8 | 1 | 2 | 0 |
| **Médio** | 0 | 0 | 5 | 6 | 1 |
| **Baixo** | 0 | 0 | 0 | 11 | 1 |

Acerto por severidade: Crítico 75% · Alto 66,7% · Médio 41,7% · Baixo 91,7%

## Limitações

- O dataset é pequeno e fictício; os números orientam a escolha do modelo, não prometem o desempenho em dados reais.
- O leave-one-out usa apenas os outros achados do dataset como vizinhos; no sistema real a base de vizinhos cresce com o uso.
- Modelos pequenos podem variar entre execuções; a temperatura é baixa (0,1), mas não zero.
