// node:sqlite dispensa dependência nativa, mas exige Node 22.5 ou mais recente.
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

// SAAC_DB_PATH permite usar outro arquivo (ou ':memory:') nos testes.
const dbPath = process.env.SAAC_DB_PATH || path.join(__dirname, 'saac.db');
const db = new DatabaseSync(dbPath);

// O SQLite só aplica chaves estrangeiras com este PRAGMA ligado.
db.exec('PRAGMA foreign_keys = ON;');

// O LIKE do SQLite só ignora a caixa em ASCII; a função cobre acentos sem exigir coluna extra.
// db.function existe a partir do Node 22.13; antes disso a busca fica no LIKE simples.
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

// O SQLite não tem ADD COLUMN IF NOT EXISTS.
function adicionarColunaSeNaoExistir(tabela, coluna, definicao) {
  const existe = db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna);
  if (!existe) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
}

adicionarColunaSeNaoExistir('achados', 'excluido_em', 'TEXT');

// `versao` detecta edição concorrente: o PUT envia a versão que o usuário viu.
adicionarColunaSeNaoExistir('achados', 'versao', 'INTEGER NOT NULL DEFAULT 1');

// Órgão é removido logicamente quando todos os seus achados já estão excluídos.
adicionarColunaSeNaoExistir('orgaos', 'excluido_em', 'TEXT');

// Perfil padrão: 'auditor'.
adicionarColunaSeNaoExistir('usuarios', 'perfil', "TEXT NOT NULL DEFAULT 'auditor'");
// Bancos antigos sem admin: o primeiro usuário cadastrado é promovido.
db.exec(`
  UPDATE usuarios SET perfil = 'admin'
  WHERE id = (SELECT MIN(id) FROM usuarios)
    AND NOT EXISTS (SELECT 1 FROM usuarios WHERE perfil = 'admin');
`);

adicionarColunaSeNaoExistir('achados', 'recomendacao', 'TEXT');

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

// Cada linha guarda o estado do achado anterior a uma edição.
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

// O SQLite não altera CHECK: para aceitar um tipo novo de uso, a tabela é recriada com os dados preservados.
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

db.exec(`
  CREATE TABLE IF NOT EXISTS achados_embedding (
    achado_id INTEGER PRIMARY KEY,
    vetor TEXT NOT NULL,
    modelo TEXT NOT NULL,
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (achado_id) REFERENCES achados(id)
  );
`);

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

// `sem_achados_justificativa` permite concluir uma auditoria sem nenhum achado.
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
// Vínculo opcional: achados de bancos antigos ficam sem auditoria.
adicionarColunaSeNaoExistir('achados', 'auditoria_id', 'INTEGER REFERENCES auditorias(id)');
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_auditorias_orgao_status ON auditorias (orgao_id, status);
  CREATE INDEX IF NOT EXISTS idx_auditorias_responsavel ON auditorias (responsavel_id);
  CREATE INDEX IF NOT EXISTS idx_achados_auditoria ON achados (auditoria_id);
`);

adicionarColunaSeNaoExistir('achados', 'prazo_limite', 'TEXT');
adicionarColunaSeNaoExistir('achados', 'resolvido_em', 'TEXT');
adicionarColunaSeNaoExistir('auditoria', 'motivo', 'TEXT');
// Bancos antigos: prazo limite = dia da abertura em Fortaleza + SLA.
const { CONFIG } = require('./services/regras');
Object.entries(CONFIG.slaDias).forEach(([severidade, dias]) => {
  db.prepare("UPDATE achados SET prazo_limite = date(criado_em, '-3 hours', ?) WHERE prazo_limite IS NULL AND severidade = ?")
    .run(`+${dias} days`, severidade);
});
db.exec("UPDATE achados SET resolvido_em = COALESCE(atualizado_em, criado_em) WHERE resolvido_em IS NULL AND status = 'Implementado';");
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_achados_orgao_status ON achados (orgao_id, status);
  CREATE INDEX IF NOT EXISTS idx_achados_status_prazo ON achados (status, prazo_limite);
  CREATE INDEX IF NOT EXISTS idx_achados_severidade ON achados (severidade);
  CREATE INDEX IF NOT EXISTS idx_planos_status_prazo ON planos_acao (status, prazo);
`);

// O SQLite não acrescenta CHECK a tabela existente; gatilhos validam os enums nas novas gravações.
// São recriados para acompanhar o domínio.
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

// As views não guardam dados, então podem ser recriadas a cada inicialização.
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

db.TIPOS_IA = TIPOS_IA;
module.exports = db;
