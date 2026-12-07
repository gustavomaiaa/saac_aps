// O documento docs/MODELO_RELACIONAL.md não pode divergir do banco: diagrama e dicionário são comparados
// com PRAGMA table_info / foreign_key_list do schema criado pelo db.js.
const h = require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const documento = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'MODELO_RELACIONAL.md'), 'utf8').replace(/\r\n/g, '\n');

const tabelasReais = h.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
  .map((t) => t.name).sort();
const colunasReais = (t) => h.db.prepare(`PRAGMA table_info(${t})`).all();
const fksReais = (t) => h.db.prepare(`PRAGMA foreign_key_list(${t})`).all();

// Blocos "nome { TIPO coluna [PK|FK] }" do erDiagram
function entidadesDoDiagrama() {
  const diagrama = documento.match(/```mermaid\nerDiagram\n([\s\S]*?)```/)[1];
  const entidades = {};
  for (const [, nome, corpo] of diagrama.matchAll(/^ {4}(\w+) \{\n([\s\S]*?)^ {4}\}/gm)) {
    entidades[nome] = corpo.trim().split('\n').map((linha) => {
      const [, tipo, coluna, chaves = ''] = linha.trim().match(/^(\w+) (\w+)(?: (PK, FK|PK|FK))?$/);
      return { tipo, coluna, pk: chaves.includes('PK'), fk: chaves.includes('FK') };
    });
  }
  return entidades;
}

// Seções "### tabela" do dicionário de dados
function dicionario() {
  const tabelas = {};
  for (const secao of documento.split(/^### /m).slice(1)) {
    const nome = secao.split('\n')[0].trim();
    tabelas[nome] = [...secao.split(/^## /m)[0].matchAll(/^\| (\w+) \| (INTEGER|TEXT) \|/gm)].map(([, coluna, tipo]) => ({ coluna, tipo }));
  }
  return tabelas;
}

const simplificar = (lista) => lista.map((c) => `${c.coluna}:${c.tipo}`).sort();

test('o diagrama tem exatamente as tabelas do banco', () => {
  assert.deepStrictEqual(Object.keys(entidadesDoDiagrama()).sort(), tabelasReais);
});

test('colunas, tipos, PK e FK do diagrama batem com o schema real', () => {
  const diagrama = entidadesDoDiagrama();
  for (const tabela of tabelasReais) {
    const reais = colunasReais(tabela);
    assert.deepStrictEqual(simplificar(diagrama[tabela]), simplificar(reais.map((c) => ({ coluna: c.name, tipo: c.type }))), tabela);
    assert.deepStrictEqual(diagrama[tabela].filter((c) => c.pk).map((c) => c.coluna), reais.filter((c) => c.pk).map((c) => c.name), `PK de ${tabela}`);
    assert.deepStrictEqual(diagrama[tabela].filter((c) => c.fk).map((c) => c.coluna).sort(), fksReais(tabela).map((f) => f.from).sort(), `FK de ${tabela}`);
  }
});

test('toda FK real aparece como relacionamento no diagrama', () => {
  for (const tabela of tabelasReais) {
    for (const fk of fksReais(tabela)) {
      assert.match(documento, new RegExp(`^ {4}${fk.table} [|}o{-]+ ${tabela} :`, 'm'), `${fk.table} -> ${tabela}`);
    }
  }
});

test('o dicionário de dados cobre todas as tabelas e colunas', () => {
  const doc = dicionario();
  assert.deepStrictEqual(Object.keys(doc).sort(), tabelasReais);
  for (const tabela of tabelasReais) {
    assert.deepStrictEqual(simplificar(doc[tabela]), simplificar(colunasReais(tabela).map((c) => ({ coluna: c.name, tipo: c.type }))), tabela);
  }
});

test('os enums documentados são impostos pelo banco (CHECK ou gatilho)', () => {
  h.db.prepare("INSERT INTO usuarios (nome, email, senha, area) VALUES ('x', 'x@x.com', 'h', 'Outra')").run();
  h.db.prepare("INSERT INTO orgaos (nome, tipo) VALUES ('Órgão', 'Prefeitura')").run();
  const inserir = "INSERT INTO achados (titulo, descricao, severidade, status, orgao_id, criado_por_id) VALUES ('t', 'd', ?, ?, 1, 1)";
  assert.throws(() => h.db.prepare(inserir).run('Urgente', 'Em aberto'), /CHECK/);
  assert.throws(() => h.db.prepare(inserir).run('Alto', 'Fechado'), /CHECK/);
  h.db.prepare(inserir).run('Alto', 'Em aberto');
  assert.throws(() => h.db.prepare("UPDATE achados SET status = 'Fechado'").run(), /CHECK/);
  assert.throws(() => h.db.prepare("UPDATE orgaos SET tipo = 'Empresa'").run(), /CHECK/);
  assert.throws(() => h.db.prepare("UPDATE usuarios SET perfil = 'root'").run(), /CHECK/);
});
