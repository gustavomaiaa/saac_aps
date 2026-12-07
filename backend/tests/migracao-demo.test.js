// Migração de um banco no schema anterior (sem as colunas das regras) e banco de demonstração.
// Sempre em arquivos temporários; o Ollama aponta para uma porta fechada.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const BACKEND = path.join(__dirname, '..');
const temporario = (nome) => path.join(os.tmpdir(), `saac_${nome}_${process.pid}.db`);
const apagar = (arquivo) => ['', '-wal', '-shm', '-journal'].forEach((s) => fs.rmSync(arquivo + s, { force: true }));

// Executa um trecho em outro processo, com o banco indicado, e devolve o JSON impresso na última linha
function executar(arquivo, trecho) {
  const env = { ...process.env, SAAC_DB_PATH: arquivo, OLLAMA_URL: 'http://127.0.0.1:1', JWT_SECRET: 'segredo-de-teste-da-migracao' };
  const r = spawnSync(process.execPath, ['-e', trecho], { cwd: BACKEND, env, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

// Schema como estava antes das regras de negócio, com dados
function criarBancoAntigo(arquivo) {
  const db = new DatabaseSync(arquivo);
  db.exec(`
    CREATE TABLE usuarios (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, senha TEXT NOT NULL,
      area TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT (datetime('now')), perfil TEXT NOT NULL DEFAULT 'auditor');
    CREATE TABLE orgaos (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, tipo TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')), excluido_em TEXT);
    CREATE TABLE achados (id INTEGER PRIMARY KEY AUTOINCREMENT, titulo TEXT NOT NULL, descricao TEXT NOT NULL, severidade TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Em aberto', orgao_id INTEGER NOT NULL, criado_por_id INTEGER NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now')), atualizado_em TEXT, excluido_em TEXT,
      versao INTEGER NOT NULL DEFAULT 1, recomendacao TEXT,
      FOREIGN KEY (orgao_id) REFERENCES orgaos(id), FOREIGN KEY (criado_por_id) REFERENCES usuarios(id));
    CREATE TABLE ia_uso (id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id INTEGER NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('recomendacao', 'padroes', 'severidade')), achado_id INTEGER, modelo TEXT NOT NULL,
      tempo_ms INTEGER NOT NULL, resultado TEXT NOT NULL DEFAULT 'pendente' CHECK (resultado IN ('aceita', 'descartada', 'pendente')),
      criado_em TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, usuario_id INTEGER NOT NULL,
      acao TEXT NOT NULL CHECK (acao IN ('criar', 'editar', 'excluir', 'restaurar')), entidade TEXT NOT NULL,
      entidade_id INTEGER NOT NULL, antes TEXT, depois TEXT, criado_em TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO usuarios (nome, email, senha, area, perfil) VALUES ('Antiga', 'a@a.com', 'x', 'Saúde', 'admin');
    INSERT INTO orgaos (nome, tipo) VALUES ('Órgão antigo', 'Secretaria');
    INSERT INTO achados (titulo, descricao, severidade, status, orgao_id, criado_por_id, criado_em, atualizado_em, recomendacao) VALUES
      ('Antigo aberto', 'd', 'Alto', 'Em aberto', 1, 1, '2026-01-11 02:00:00', NULL, 'Texto mantido'),
      ('Antigo implementado', 'd', 'Baixo', 'Implementado', 1, 1, '2026-01-10 12:00:00', '2026-02-01 12:00:00', NULL);
    INSERT INTO ia_uso (usuario_id, tipo, modelo, tempo_ms) VALUES (1, 'severidade', 'llama3.2:3b', 10);
    INSERT INTO auditoria (usuario_id, acao, entidade, entidade_id) VALUES (1, 'criar', 'achado', 1);
  `);
  db.close();
}

test('migração sobre o schema anterior preserva os dados e preenche prazo limite e data de resolução', () => {
  const arquivo = temporario('migracao');
  try {
    criarBancoAntigo(arquivo);
    const trecho = `require('./db'); delete require.cache[require.resolve('./db')]; const db = require('./db'); // 2 inicializações
      db.prepare("INSERT INTO ia_uso (usuario_id, tipo, modelo, tempo_ms) VALUES (1, 'prazo', 'm', 1)").run();
      console.log(JSON.stringify({
        achados: db.prepare('SELECT titulo, recomendacao, prazo_limite, resolvido_em FROM achados ORDER BY id').all(),
        usos: db.prepare('SELECT tipo FROM ia_uso ORDER BY id').all().map((u) => u.tipo),
        auditoria: db.prepare('SELECT acao, motivo FROM auditoria').all(),
        planos: db.prepare('SELECT COUNT(*) AS n FROM planos_acao').get().n,
      }));`;
    const r = executar(arquivo, trecho);
    assert.deepStrictEqual(r.achados, [
      // 02:00 UTC de 11/01 é 10/01 em Fortaleza; Alto = 30 dias
      { titulo: 'Antigo aberto', recomendacao: 'Texto mantido', prazo_limite: '2026-02-09', resolvido_em: null },
      { titulo: 'Antigo implementado', recomendacao: null, prazo_limite: '2026-04-10', resolvido_em: '2026-02-01 12:00:00' },
    ]);
    assert.deepStrictEqual(r.usos, ['severidade', 'prazo']);
    assert.deepStrictEqual(r.auditoria, [{ acao: 'criar', motivo: null }]);
    assert.strictEqual(r.planos, 0);
  } finally {
    apagar(arquivo);
  }
});

test('npm run demo recria o banco com atraso, alto risco, planos parciais e um órgão em cada classe', () => {
  const arquivo = temporario('demo');
  try {
    const env = { ...process.env, SAAC_DEMO_DB: arquivo, OLLAMA_URL: 'http://127.0.0.1:1' };
    for (let i = 0; i < 2; i += 1) { // recriar por cima não duplica
      const r = spawnSync(process.execPath, [path.join(BACKEND, 'demo.js')], { env, encoding: 'utf8' });
      assert.strictEqual(r.status, 0, r.stderr);
    }
    const resumo = executar(arquivo, `const c = require('./services/consultas');
      const achados = c.listarAchados('', [], { ordem: 'risco' });
      console.log(JSON.stringify({
        total: achados.length,
        maiorRisco: [achados[0].titulo, achados[0].risco],
        atrasados: achados.filter((a) => a.situacao_prazo === 'Atrasado').length,
        vencendo: achados.filter((a) => a.situacao_prazo === 'Vence em até 7 dias').length,
        parciais: achados.filter((a) => a.progresso.concluidos > 0 && a.progresso.concluidos < a.progresso.total).length,
        sugeridos: achados.filter((a) => a.sugerir_implementado).length,
        classes: c.rankingOrgaos().map((o) => o.classificacao),
        dash: c.indicadoresDashboard(),
      }));`);
    assert.strictEqual(resumo.total, 12);
    assert.deepStrictEqual(resumo.maiorRisco, ['Licitação sem documentação adequada', 14]);
    assert.strictEqual(resumo.atrasados, 2);
    assert.strictEqual(resumo.vencendo, 2);
    assert.strictEqual(resumo.parciais, 1);
    assert.strictEqual(resumo.sugeridos, 1);
    assert.deepStrictEqual(resumo.classes, ['Baixo risco', 'Baixo risco', 'Médio risco', 'Alto risco']);
    assert.strictEqual(resumo.dash.planos_vencidos, 1);
    assert.strictEqual(resumo.dash.taxa_resolucao, 18);
    assert.strictEqual(resumo.dash.tempo_medio_resolucao_dias, 25);
  } finally {
    apagar(arquivo);
  }
});
