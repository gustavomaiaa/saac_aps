const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const pacote = require('../package.json');
const db = require('../db');

before(() => h.iniciar());
after(() => h.encerrar());

test('/api/health informa a mesma versão do package.json', async () => {
  const r = await h.req('GET', '/health');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.status, 'ok');
  assert.strictEqual(r.corpo.versao, pacote.version);
});

test('/api/health informa o estado do banco e nada além do esperado', async () => {
  const r = await h.req('GET', '/health');
  assert.deepStrictEqual(r.corpo, { status: 'ok', servico: 'SAAC API', versao: pacote.version, banco: 'ok' });
});

test('/api/health responde 503 sem vazar o erro quando o banco não responde', async () => {
  const original = db.prepare;
  db.prepare = () => { throw new Error('SQLITE_CORRUPT: /caminho/secreto/saac.db'); };
  try {
    const r = await h.req('GET', '/health');
    assert.strictEqual(r.status, 503);
    assert.deepStrictEqual(r.corpo, { status: 'erro', servico: 'SAAC API', versao: pacote.version, banco: 'indisponivel' });
    assert.doesNotMatch(r.texto, /SQLITE|secreto/);
  } finally {
    db.prepare = original;
  }
});
