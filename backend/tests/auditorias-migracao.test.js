// Sprint VI: um banco da Sprint V (sem auditorias, sem achados.auditoria_id, ia_uso com CHECK antigo) é migrado sem perder dados.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

test('migração Sprint V → VI: cria auditorias, acrescenta auditoria_id e amplia ia_uso preservando os dados', () => {
  const arquivo = path.join(os.tmpdir(), `saac_sprint6_${process.pid}.db`);
  try {
    const antigo = new DatabaseSync(arquivo);
    antigo.exec(`CREATE TABLE usuarios (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, senha TEXT NOT NULL, area TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE orgaos (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, tipo TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE achados (id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL, descricao TEXT NOT NULL, severidade TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Em aberto', orgao_id INTEGER NOT NULL, criado_por_id INTEGER NOT NULL, criado_em TEXT NOT NULL DEFAULT (datetime('now')), atualizado_em TEXT);
      CREATE TABLE ia_uso (id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id INTEGER NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('recomendacao', 'padroes', 'severidade', 'prazo')), achado_id INTEGER, modelo TEXT NOT NULL, tempo_ms INTEGER NOT NULL, resultado TEXT NOT NULL DEFAULT 'pendente' CHECK (resultado IN ('aceita', 'descartada', 'pendente')), criado_em TEXT NOT NULL DEFAULT (datetime('now')), FOREIGN KEY (usuario_id) REFERENCES usuarios(id), FOREIGN KEY (achado_id) REFERENCES achados(id));
      INSERT INTO usuarios (nome,email,senha,area) VALUES ('A','a@a.com','x','Saúde');
      INSERT INTO orgaos (nome,tipo) VALUES ('Antigo','Secretaria');
      INSERT INTO achados (titulo,descricao,severidade,orgao_id,criado_por_id) VALUES ('Achado antigo 1','d','Alto',1,1);
      INSERT INTO ia_uso (usuario_id,tipo,achado_id,modelo,tempo_ms,resultado) VALUES (1,'severidade',1,'llama3.2:3b',900,'aceita');`);
    antigo.close();
    const dbjs = JSON.stringify(path.join(__dirname, '..', 'db.js'));
    const script = `const db=require(${dbjs});
      db.prepare("INSERT INTO auditorias (orgao_id,titulo,escopo,periodo_inicio,periodo_fim,responsavel_id) VALUES (1,'T','E','2025-01-01','2025-12-31',1)").run();
      db.prepare('UPDATE achados SET auditoria_id = 1 WHERE id = 1').run();
      db.prepare("INSERT INTO ia_uso (usuario_id,tipo,modelo,tempo_ms,detalhe) VALUES (1,'importacao','m',1,'{}')").run();
      let periodoRuim = false; try { db.prepare("INSERT INTO auditorias (orgao_id,titulo,escopo,periodo_inicio,periodo_fim,responsavel_id) VALUES (1,'T','E','2025-12-31','2025-01-01',1)").run(); } catch (e) { periodoRuim = true; }
      console.log(JSON.stringify({
        achado: db.prepare('SELECT titulo, auditoria_id FROM achados WHERE id = 1').get(),
        uso: db.prepare("SELECT tipo, resultado, detalhe FROM ia_uso WHERE id = 1").get(),
        view: db.prepare('SELECT auditoria_titulo FROM vw_achados_detalhados WHERE id = 1').get(),
        indices: db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%auditoria%' AND name <> 'idx_auditoria_entidade' ORDER BY name").all().map((i) => i.name),
        periodoRuim,
      }));
      require(${dbjs});`;
    const r = spawnSync(process.execPath, ['-e', script], { env: { ...process.env, SAAC_DB_PATH: arquivo }, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    const saida = JSON.parse(r.stdout.trim().split('\n').pop());
    assert.deepStrictEqual(saida.achado, { titulo: 'Achado antigo 1', auditoria_id: 1 });
    assert.deepStrictEqual(saida.uso, { tipo: 'severidade', resultado: 'aceita', detalhe: null });
    assert.deepStrictEqual(saida.view, { auditoria_titulo: 'T' });
    assert.deepStrictEqual(saida.indices, ['idx_achados_auditoria', 'idx_auditorias_orgao_status', 'idx_auditorias_responsavel']);
    assert.strictEqual(saida.periodoRuim, true);
    // reabrir o banco já migrado (segunda inicialização) é idempotente
    const de_novo = spawnSync(process.execPath, ['-e', `require(${dbjs});console.log('ok')`], { env: { ...process.env, SAAC_DB_PATH: arquivo }, encoding: 'utf8' });
    assert.strictEqual(de_novo.status, 0, de_novo.stderr);
  } finally {
    ['', '-wal', '-shm', '-journal'].forEach((s) => fs.rmSync(arquivo + s, { force: true }));
  }
});
