// db.js — inicializa o banco SQLite e as tabelas do sistema
// Usa o modulo nativo node:sqlite (embutido no Node.js >= 22.5),
// sem dependencia nativa (sem compilador C++ necessario).
const path = require('path');
const { normalizarBusca } = require('./services/texto');

let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (erro) {
  console.error(
    '\n❌ Seu Node.js não tem suporte a node:sqlite habilitado.\n' +
    '   Atualize o Node para a versao 22.5+ (recomendado: 22 LTS ou superior).\n'
  );
  throw erro;
}

// SAAC_DB_PATH permite usar outro arquivo (ou ':memory:') nos testes automatizados
const dbPath = process.env.SAAC_DB_PATH || path.join(__dirname, 'saac.db');
const db = new DatabaseSync(dbPath);

// Garante integridade referencial (FK) entre achados e orgaos/usuarios
db.exec('PRAGMA foreign_keys = ON;');

// Busca sem acento e sem diferença de maiúsculas: o LIKE do SQLite só ignora a caixa de letras ASCII, então o texto é
// normalizado por uma função do próprio banco (normalizar_busca). Assim vale para os registros já existentes e para
// qualquer caminho de gravação (criar, editar, desfazer, seed), sem coluna extra para manter em dia.
// db.function existe a partir do Node 22.13; antes disso a busca volta a ser a comparação simples do LIKE.
db.buscaNormalizada = typeof db.function === 'function';
if (db.buscaNormalizada) db.function('normalizar_busca', { deterministic: true }, (texto) => normalizarBusca(texto));

db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    senha TEXT NOT NULL,
    area TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// --- Sprint IV: entidades relacionadas (CRUD) ---
// Relação 1:N — um Orgao possui varios Achados (igual ao exemplo
// "Professor x Disciplina" dado pelo professor).
db.exec(`
  CREATE TABLE IF NOT EXISTS orgaos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS achados (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    descricao TEXT NOT NULL,
    severidade TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Em aberto',
    orgao_id INTEGER NOT NULL,
    criado_por_id INTEGER NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    atualizado_em TEXT,
    FOREIGN KEY (orgao_id) REFERENCES orgaos(id),
    FOREIGN KEY (criado_por_id) REFERENCES usuarios(id)
  );
`);

// Migracao idempotente: adiciona a coluna somente se ela ainda nao existir
function adicionarColunaSeNaoExistir(tabela, coluna, definicao) {
  const existe = db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna);
  if (!existe) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
}

// --- Sprint V: exclusao logica de achados ---
adicionarColunaSeNaoExistir('achados', 'excluido_em', 'TEXT');

// --- Controle de edição concorrente: `versao` aumenta a cada alteração do achado (PUT envia a versão que o usuário viu) ---
adicionarColunaSeNaoExistir('achados', 'versao', 'INTEGER NOT NULL DEFAULT 1');

// --- Órgão removido logicamente (quando todos os seus achados já estão excluídos) ---
adicionarColunaSeNaoExistir('orgaos', 'excluido_em', 'TEXT');

// --- Sprint V: perfil de acesso ('auditor' por padrao; o primeiro usuario e 'admin') ---
adicionarColunaSeNaoExistir('usuarios', 'perfil', "TEXT NOT NULL DEFAULT 'auditor'");
// Bancos antigos: se ainda nao ha nenhum admin, o primeiro usuario cadastrado vira admin
db.exec(`
  UPDATE usuarios SET perfil = 'admin'
  WHERE id = (SELECT MIN(id) FROM usuarios)
    AND NOT EXISTS (SELECT 1 FROM usuarios WHERE perfil = 'admin');
`);

// --- Sprint V: recomendacao da IA (editavel pelo auditor) ---
adicionarColunaSeNaoExistir('achados', 'recomendacao', 'TEXT');

// --- Sprint V: metricas de uso da IA (explicabilidade) ---
// Sprint VI: novos tipos (importacao, pergunta, relatorio) e a coluna `detalhe` (JSON com concordância, confiança etc.)
const TIPOS_IA = ['recomendacao', 'padroes', 'severidade', 'prazo', 'importacao', 'pergunta', 'relatorio'];
const TIPOS_IA_SQL = TIPOS_IA.map((t) => `'${t}'`).join(', ');
db.exec(`
  CREATE TABLE IF NOT EXISTS ia_uso (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN (${TIPOS_IA_SQL})),
    achado_id INTEGER,
    modelo TEXT NOT NULL,
    tempo_ms INTEGER NOT NULL,
    resultado TEXT NOT NULL DEFAULT 'pendente' CHECK (resultado IN ('aceita', 'descartada', 'pendente')),
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    detalhe TEXT,
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
    FOREIGN KEY (achado_id) REFERENCES achados(id)
  );
`);

// --- Sprint V: historico de edicoes de achados (padrao Memento) ---
// Cada linha guarda um snapshot (estado_json) do achado ANTES de uma edicao.
db.exec(`
  CREATE TABLE IF NOT EXISTS achados_historico (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    achado_id INTEGER NOT NULL,
    rotulo TEXT NOT NULL,
    estado_json TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    usuario_id INTEGER NOT NULL,
    FOREIGN KEY (achado_id) REFERENCES achados(id),
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
  );
`);

// Migracao: bancos criados antes de um tipo de uso novo (severidade sugerida, prazo, importacao...) tem um CHECK que nao
// aceita o tipo. SQLite nao altera CHECK, entao a tabela e recriada (dados preservados, idempotente).
const sqlIaUso = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ia_uso'").get().sql;
if (!TIPOS_IA.every((tipo) => sqlIaUso.includes(`'${tipo}'`)) || !sqlIaUso.includes('detalhe')) {
  const colunasAntigas = db.prepare('PRAGMA table_info(ia_uso)').all().map((c) => c.name);
  const colunasNovas = ['id', 'usuario_id', 'tipo', 'achado_id', 'modelo', 'tempo_ms', 'resultado', 'criado_em', 'detalhe'];
  const comuns = colunasNovas.filter((c) => colunasAntigas.includes(c)).join(', ');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE ia_uso_nova (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        usuario_id INTEGER NOT NULL,
        tipo TEXT NOT NULL CHECK (tipo IN (${TIPOS_IA_SQL})),
        achado_id INTEGER,
        modelo TEXT NOT NULL,
        tempo_ms INTEGER NOT NULL,
        resultado TEXT NOT NULL DEFAULT 'pendente' CHECK (resultado IN ('aceita', 'descartada', 'pendente')),
        criado_em TEXT NOT NULL DEFAULT (datetime('now')),
        detalhe TEXT,
        FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
        FOREIGN KEY (achado_id) REFERENCES achados(id)
      );
    `);
    db.exec(`INSERT INTO ia_uso_nova (${comuns}) SELECT ${comuns} FROM ia_uso;`);
    db.exec('DROP TABLE ia_uso;');
    db.exec('ALTER TABLE ia_uso_nova RENAME TO ia_uso;');
    db.exec('COMMIT');
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

// --- Achados semelhantes: embedding (vetor em JSON) de cada achado ---
db.exec(`
  CREATE TABLE IF NOT EXISTS achados_embedding (
    achado_id INTEGER PRIMARY KEY,
    vetor TEXT NOT NULL,
    modelo TEXT NOT NULL,
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (achado_id) REFERENCES achados(id)
  );
`);

// --- Auditoria: quem fez o que e quando (criar, editar, excluir e restaurar achados) ---
db.exec(`
  CREATE TABLE IF NOT EXISTS auditoria (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER NOT NULL,
    acao TEXT NOT NULL CHECK (acao IN ('criar', 'editar', 'excluir', 'restaurar')),
    entidade TEXT NOT NULL,
    entidade_id INTEGER NOT NULL,
    antes TEXT,
    depois TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
  );
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_auditoria_entidade ON auditoria (entidade, entidade_id);');

// --- Sprint V: planos de ação (1 achado possui N planos); exclusão lógica por `excluido` ---
db.exec(`
  CREATE TABLE IF NOT EXISTS planos_acao (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    achado_id INTEGER NOT NULL,
    descricao TEXT NOT NULL,
    responsavel TEXT NOT NULL,
    prazo TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pendente' CHECK (status IN ('Pendente', 'Em andamento', 'Concluído')),
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    atualizado_em TEXT,
    versao INTEGER NOT NULL DEFAULT 1,
    excluido INTEGER NOT NULL DEFAULT 0 CHECK (excluido IN (0, 1)),
    FOREIGN KEY (achado_id) REFERENCES achados(id)
  );
`);
db.exec('CREATE INDEX IF NOT EXISTS idx_planos_achado ON planos_acao (achado_id, excluido);');

// --- Sprint VI: auditorias (programa de auditoria de um órgão). 1 órgão possui N auditorias; 1 auditoria agrupa N achados ---
// `excluido` é a exclusão lógica; `sem_achados_justificativa` permite concluir uma auditoria sem nenhum achado.
db.exec(`
  CREATE TABLE IF NOT EXISTS auditorias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    orgao_id INTEGER NOT NULL,
    titulo TEXT NOT NULL,
    escopo TEXT NOT NULL,
    periodo_inicio TEXT NOT NULL,
    periodo_fim TEXT NOT NULL,
    responsavel_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'Planejada' CHECK (status IN ('Planejada', 'Em execução', 'Concluída', 'Cancelada')),
    sem_achados_justificativa TEXT,
    criado_em TEXT NOT NULL DEFAULT (datetime('now')),
    atualizado_em TEXT,
    versao INTEGER NOT NULL DEFAULT 1,
    excluido INTEGER NOT NULL DEFAULT 0 CHECK (excluido IN (0, 1)),
    CHECK (periodo_fim >= periodo_inicio),
    FOREIGN KEY (orgao_id) REFERENCES orgaos(id),
    FOREIGN KEY (responsavel_id) REFERENCES usuarios(id)
  );
`);
// Achados ganham o vínculo opcional com uma auditoria (bancos antigos: os achados existentes ficam sem auditoria)
adicionarColunaSeNaoExistir('achados', 'auditoria_id', 'INTEGER REFERENCES auditorias(id)');
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_auditorias_orgao_status ON auditorias (orgao_id, status);
  CREATE INDEX IF NOT EXISTS idx_auditorias_responsavel ON auditorias (responsavel_id);
  CREATE INDEX IF NOT EXISTS idx_achados_auditoria ON achados (auditoria_id);
`);

// --- Regras de negócio: SLA, data de resolução e motivo das mudanças de status ---
adicionarColunaSeNaoExistir('achados', 'prazo_limite', 'TEXT');
adicionarColunaSeNaoExistir('achados', 'resolvido_em', 'TEXT');
adicionarColunaSeNaoExistir('auditoria', 'motivo', 'TEXT');
// Bancos existentes: preenche o prazo limite (dia da abertura em Fortaleza + SLA) e a data de resolução
const { CONFIG } = require('./services/regras');
Object.entries(CONFIG.slaDias).forEach(([severidade, dias]) => {
  db.prepare("UPDATE achados SET prazo_limite = date(criado_em, '-3 hours', ?) WHERE prazo_limite IS NULL AND severidade = ?")
    .run(`+${dias} days`, severidade);
});
db.exec("UPDATE achados SET resolvido_em = COALESCE(atualizado_em, criado_em) WHERE resolvido_em IS NULL AND status = 'Implementado';");
// Índices dos campos filtrados e ordenados
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_achados_orgao_status ON achados (orgao_id, status);
  CREATE INDEX IF NOT EXISTS idx_achados_status_prazo ON achados (status, prazo_limite);
  CREATE INDEX IF NOT EXISTS idx_achados_severidade ON achados (severidade);
  CREATE INDEX IF NOT EXISTS idx_planos_status_prazo ON planos_acao (status, prazo);
`);

// --- Integridade dos enums das tabelas antigas ---
// O SQLite não permite acrescentar CHECK a uma tabela existente; gatilhos fazem o mesmo papel sem recriá-la
// (valem para inserções e alterações; dados já gravados não são tocados). Recriados para acompanhar o domínio.
const { SEVERIDADES, STATUS, TIPOS_ORGAO, PERFIS } = require('./services/dominio');
[['achados', 'severidade', SEVERIDADES], ['achados', 'status', STATUS], ['orgaos', 'tipo', TIPOS_ORGAO], ['usuarios', 'perfil', PERFIS]]
  .forEach(([tabela, coluna, valores]) => {
    const lista = valores.map((valor) => `'${valor}'`).join(', ');
    [['ins', 'INSERT'], ['upd', `UPDATE OF ${coluna}`]].forEach(([sufixo, operacao]) => {
      const nome = `trg_${tabela}_${coluna}_${sufixo}`;
      db.exec(`DROP TRIGGER IF EXISTS ${nome};`);
      db.exec(`CREATE TRIGGER ${nome} BEFORE ${operacao} ON ${tabela} WHEN NEW.${coluna} NOT IN (${lista})
               BEGIN SELECT RAISE(ABORT, 'CHECK constraint failed: ${tabela}.${coluna}'); END;`);
    });
  });

// --- Sprint V: views usadas pelo dashboard e pelas listagens ---
// Recriadas a cada inicializacao (nao guardam dados, entao e seguro e idempotente).
db.exec('DROP VIEW IF EXISTS vw_achados_detalhados;');
db.exec(`
  CREATE VIEW vw_achados_detalhados AS
  SELECT a.*, o.nome AS orgao_nome, o.tipo AS orgao_tipo, u.nome AS criado_por_nome, au.titulo AS auditoria_titulo
  FROM achados a
  JOIN orgaos o ON o.id = a.orgao_id
  JOIN usuarios u ON u.id = a.criado_por_id
  LEFT JOIN auditorias au ON au.id = a.auditoria_id
  WHERE a.excluido_em IS NULL;
`);

db.exec('DROP VIEW IF EXISTS vw_resumo_orgaos;');
db.exec(`
  CREATE VIEW vw_resumo_orgaos AS
  SELECT o.id AS orgao_id, o.nome, o.tipo,
         COUNT(a.id) AS total_achados,
         COALESCE(SUM(CASE WHEN a.severidade = 'Crítico' THEN 1 ELSE 0 END), 0) AS total_critico,
         COALESCE(SUM(CASE WHEN a.severidade = 'Alto' THEN 1 ELSE 0 END), 0) AS total_alto,
         COALESCE(SUM(CASE WHEN a.severidade = 'Médio' THEN 1 ELSE 0 END), 0) AS total_medio,
         COALESCE(SUM(CASE WHEN a.severidade = 'Baixo' THEN 1 ELSE 0 END), 0) AS total_baixo
  FROM orgaos o
  LEFT JOIN achados a ON a.orgao_id = o.id AND a.excluido_em IS NULL
  WHERE o.excluido_em IS NULL
  GROUP BY o.id;
`);

db.TIPOS_IA = TIPOS_IA; // tipos de uso da IA aceitos em ia_uso (usado pela tela de qualidade)
module.exports = db;
