# Modelo relacional — SAAC

Banco **SQLite** (módulo nativo `node:sqlite`), criado e migrado por [backend/db.js](../backend/db.js).
O teste [backend/tests/modelo-relacional.test.js](../backend/tests/modelo-relacional.test.js) compara o diagrama e o
dicionário abaixo com o banco real (`PRAGMA table_info` e `PRAGMA foreign_key_list`): se divergirem, o CI falha.

## Diagrama entidade-relacionamento

```mermaid
erDiagram
    usuarios ||--o{ achados : "cria"
    orgaos ||--o{ achados : "possui"
    achados ||--o{ planos_acao : "e tratado por"
    achados ||--o{ achados_historico : "tem versoes (Memento)"
    achados ||--o| achados_embedding : "tem vetor"
    achados |o--o{ ia_uso : "e citado em"
    usuarios ||--o{ achados_historico : "registra"
    usuarios ||--o{ ia_uso : "usa a IA"
    usuarios ||--o{ auditoria : "executa acao"
    orgaos ||--o{ auditorias : "e auditado em"
    usuarios ||--o{ auditorias : "responde por"
    auditorias |o--o{ achados : "reune"

    usuarios {
        INTEGER id PK
        TEXT nome
        TEXT email
        TEXT senha
        TEXT area
        TEXT criado_em
        TEXT perfil
    }
    orgaos {
        INTEGER id PK
        TEXT nome
        TEXT tipo
        TEXT criado_em
        TEXT excluido_em
    }
    achados {
        INTEGER id PK
        TEXT titulo
        TEXT descricao
        TEXT severidade
        TEXT status
        INTEGER orgao_id FK
        INTEGER criado_por_id FK
        TEXT criado_em
        TEXT atualizado_em
        TEXT excluido_em
        INTEGER versao
        TEXT recomendacao
        TEXT prazo_limite
        TEXT resolvido_em
        INTEGER auditoria_id FK
    }
    auditorias {
        INTEGER id PK
        INTEGER orgao_id FK
        TEXT titulo
        TEXT escopo
        TEXT periodo_inicio
        TEXT periodo_fim
        INTEGER responsavel_id FK
        TEXT status
        TEXT sem_achados_justificativa
        TEXT criado_em
        TEXT atualizado_em
        INTEGER versao
        INTEGER excluido
    }
    planos_acao {
        INTEGER id PK
        INTEGER achado_id FK
        TEXT descricao
        TEXT responsavel
        TEXT prazo
        TEXT status
        TEXT criado_em
        TEXT atualizado_em
        INTEGER versao
        INTEGER excluido
    }
    achados_historico {
        INTEGER id PK
        INTEGER achado_id FK
        TEXT rotulo
        TEXT estado_json
        TEXT criado_em
        INTEGER usuario_id FK
    }
    achados_embedding {
        INTEGER achado_id PK, FK
        TEXT vetor
        TEXT modelo
        TEXT atualizado_em
    }
    ia_uso {
        INTEGER id PK
        INTEGER usuario_id FK
        TEXT tipo
        INTEGER achado_id FK
        TEXT modelo
        INTEGER tempo_ms
        TEXT resultado
        TEXT criado_em
        TEXT detalhe
    }
    auditoria {
        INTEGER id PK
        INTEGER usuario_id FK
        TEXT acao
        TEXT entidade
        INTEGER entidade_id
        TEXT antes
        TEXT depois
        TEXT criado_em
        TEXT motivo
    }
```

## Entidades que sustentam as 3 funcionalidades de negócio

| Funcionalidade | Entidade principal | Entidades de apoio | Relacionamento |
|----------------|--------------------|--------------------|----------------|
| F1 — Gestão de Órgãos | `orgaos` | `auditoria` | um órgão possui N achados |
| F2 — Gestão de Achados | `achados` | `achados_historico`, `achados_embedding`, `ia_uso`, `auditoria` | cada achado pertence a 1 órgão e a 1 autor |
| F3 — Planos de ação | `planos_acao` | `auditoria` | cada plano pertence a 1 achado |
| Sprint VI — Auditorias | `auditorias` | `achados` (`auditoria_id`), `auditoria` | uma auditoria pertence a 1 órgão e reúne 0..N achados do mesmo órgão |

`usuarios` é transversal (login, autoria e permissões) e não conta como funcionalidade CRUD.

## Dicionário de dados

Datas e horas são texto em UTC (`AAAA-MM-DD HH:MM:SS`); datas de calendário (prazos) são `AAAA-MM-DD`.

### usuarios

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| nome | TEXT | NOT NULL | Nome do usuário |
| email | TEXT | NOT NULL, UNIQUE | Login |
| senha | TEXT | NOT NULL | Hash bcrypt |
| area | TEXT | NOT NULL | Área de atuação |
| criado_em | TEXT | NOT NULL, padrão agora | Data do cadastro |
| perfil | TEXT | NOT NULL, `admin` ou `auditor` (gatilho) | Perfil de acesso |

### orgaos

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| nome | TEXT | NOT NULL | Nome do órgão auditado |
| tipo | TEXT | NOT NULL, enum de tipos (gatilho) | Prefeitura, Secretaria, Autarquia, Câmara Municipal ou Fundação |
| criado_em | TEXT | NOT NULL, padrão agora | Data do cadastro |
| excluido_em | TEXT | NULL | Exclusão lógica |

### achados

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| titulo | TEXT | NOT NULL | Título |
| descricao | TEXT | NOT NULL | Descrição |
| severidade | TEXT | NOT NULL, enum (gatilho) | Crítico, Alto, Médio ou Baixo |
| status | TEXT | NOT NULL, padrão `Em aberto`, enum (gatilho) | Em aberto, Em análise, Implementado ou Rejeitado |
| orgao_id | INTEGER | NOT NULL, FK → orgaos.id | Órgão auditado |
| criado_por_id | INTEGER | NOT NULL, FK → usuarios.id | Autor |
| criado_em | TEXT | NOT NULL, padrão agora | Abertura |
| atualizado_em | TEXT | NULL | Última alteração |
| excluido_em | TEXT | NULL | Exclusão lógica |
| versao | INTEGER | NOT NULL, padrão 1 | Controle de edição concorrente (409) |
| recomendacao | TEXT | NULL | Recomendação do auditor (a IA só sugere) |
| prazo_limite | TEXT | NULL | Data limite do SLA (AAAA-MM-DD), calculada pela severidade a partir da abertura |
| resolvido_em | TEXT | NULL | Quando passou a Implementado (apagado se for reaberto) |
| auditoria_id | INTEGER | NULL, FK → auditorias.id | Auditoria em que o achado foi apurado (opcional; mesmo órgão da auditoria) |

### auditorias

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| orgao_id | INTEGER | NOT NULL, FK → orgaos.id | Órgão auditado |
| titulo | TEXT | NOT NULL | Título da auditoria |
| escopo | TEXT | NOT NULL | O que será examinado |
| periodo_inicio | TEXT | NOT NULL | Início do período auditado (AAAA-MM-DD) |
| periodo_fim | TEXT | NOT NULL, CHECK ≥ periodo_inicio | Fim do período auditado (AAAA-MM-DD) |
| responsavel_id | INTEGER | NOT NULL, FK → usuarios.id | Auditor responsável |
| status | TEXT | NOT NULL, padrão `Planejada`, CHECK | Planejada, Em execução, Concluída ou Cancelada |
| sem_achados_justificativa | TEXT | NULL | Justificativa para concluir sem nenhum achado vinculado |
| criado_em | TEXT | NOT NULL, padrão agora | Criação |
| atualizado_em | TEXT | NULL | Última alteração |
| versao | INTEGER | NOT NULL, padrão 1 | Controle de edição concorrente (409) |
| excluido | INTEGER | NOT NULL, padrão 0, CHECK 0 ou 1 | Exclusão lógica |

### planos_acao

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| achado_id | INTEGER | NOT NULL, FK → achados.id | Achado tratado |
| descricao | TEXT | NOT NULL | O que será feito |
| responsavel | TEXT | NOT NULL | Quem responde pela ação |
| prazo | TEXT | NOT NULL | Data limite |
| status | TEXT | NOT NULL, padrão `Pendente`, CHECK | Pendente, Em andamento ou Concluído |
| criado_em | TEXT | NOT NULL, padrão agora | Criação |
| atualizado_em | TEXT | NULL | Última alteração |
| versao | INTEGER | NOT NULL, padrão 1 | Controle de edição concorrente (409) |
| excluido | INTEGER | NOT NULL, padrão 0, CHECK 0 ou 1 | Exclusão lógica |

### achados_historico

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| achado_id | INTEGER | NOT NULL, FK → achados.id | Achado |
| rotulo | TEXT | NOT NULL | Rótulo da versão |
| estado_json | TEXT | NOT NULL | Estado anterior (Memento) |
| criado_em | TEXT | NOT NULL, padrão agora | Quando |
| usuario_id | INTEGER | NOT NULL, FK → usuarios.id | Quem editou |

### achados_embedding

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| achado_id | INTEGER | PK, FK → achados.id | Achado (relação 1:0..1) |
| vetor | TEXT | NOT NULL | Embedding em JSON |
| modelo | TEXT | NOT NULL | Modelo que gerou o vetor |
| atualizado_em | TEXT | NOT NULL, padrão agora | Quando |

### ia_uso

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| usuario_id | INTEGER | NOT NULL, FK → usuarios.id | Quem pediu |
| tipo | TEXT | NOT NULL, CHECK | recomendacao, padroes, severidade, prazo, importacao, pergunta ou relatorio |
| achado_id | INTEGER | NULL, FK → achados.id | Achado relacionado, quando houver |
| modelo | TEXT | NOT NULL | Modelo usado |
| tempo_ms | INTEGER | NOT NULL | Tempo de resposta |
| resultado | TEXT | NOT NULL, padrão `pendente`, CHECK | aceita, descartada ou pendente |
| criado_em | TEXT | NOT NULL, padrão agora | Quando |
| detalhe | TEXT | NULL | Métricas do uso em JSON (modo, confiança, concordância, ferramentas…), sem o texto do usuário |

### auditoria

| Campo | Tipo | Restrição | Descrição |
|-------|------|-----------|-----------|
| id | INTEGER | PK, autoincremento | Identificador |
| usuario_id | INTEGER | NOT NULL, FK → usuarios.id | Quem agiu |
| acao | TEXT | NOT NULL, CHECK | criar, editar, excluir ou restaurar |
| entidade | TEXT | NOT NULL | `achado`, `plano`, `orgao` ou `auditoria` |
| entidade_id | INTEGER | NOT NULL | Id na entidade (sem FK: a trilha sobrevive à exclusão) |
| antes | TEXT | NULL | Estado anterior em JSON |
| depois | TEXT | NULL | Estado novo em JSON |
| motivo | TEXT | NULL | Justificativa informada na mudança de status |
| criado_em | TEXT | NOT NULL, padrão agora | Quando |

## Regras de integridade

1. **Chaves estrangeiras ativas** (`PRAGMA foreign_keys = ON`): não existe achado sem órgão e autor, nem plano sem achado.
2. **Enums:** `planos_acao.status`, `planos_acao.excluido`, `auditorias.status`, `auditorias.excluido`, `ia_uso.tipo`, `ia_uso.resultado` e `auditoria.acao` usam `CHECK`.
   `achados.severidade`, `achados.status`, `orgaos.tipo` e `usuarios.perfil` usam gatilhos `BEFORE INSERT/UPDATE`
   equivalentes (o SQLite não acrescenta `CHECK` a uma tabela existente). A aplicação valida antes, em
   [backend/services/validacao.js](../backend/services/validacao.js).
3. **Exclusão lógica:** `achados.excluido_em` e `planos_acao.excluido` preservam o registro; consultas e telas os ignoram.
   `orgaos.excluido_em` é usado quando o órgão só tem achados já excluídos. Órgão sem nenhum achado é apagado
   fisicamente; órgão com achado ativo **não pode ser excluído** (409).
4. **Concorrência:** `versao` em `achados` e `planos_acao` impede sobrescrever a edição de outra pessoa (409).
5. **Índices:** `auditoria (entidade, entidade_id)` e `planos_acao (achado_id, excluido)`.

## Índices e migrações

- Índices: `idx_auditorias_orgao_status`, `idx_auditorias_responsavel`, `idx_achados_auditoria`, `idx_achados_orgao_status`, `idx_achados_status_prazo`, `idx_achados_severidade`, `idx_planos_achado`,
  `idx_planos_status_prazo` e `idx_auditoria_entidade`.
- Um `saac.db` antigo é atualizado ao iniciar o servidor: as colunas novas são acrescentadas, `prazo_limite` é preenchido
  pela data de abertura e severidade, e `resolvido_em` dos achados já implementados recebe a data da última alteração.

## Regras derivadas (não são colunas)

A pontuação de risco, o indicador de prazo, o progresso dos planos e o índice de conformidade dos órgãos são calculados
na consulta ([backend/services/consultas.js](../backend/services/consultas.js)) para nunca ficarem desatualizados. As
fórmulas estão no [README](../README.md#11-regras-de-negócio).
