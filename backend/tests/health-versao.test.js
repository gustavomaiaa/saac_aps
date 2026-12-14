// Auditoria final (B8): a versão informada em /api/health é a do package.json (fonte única).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const pacote = require('../package.json');

before(() => h.iniciar());
after(() => h.encerrar());

test('/api/health informa a mesma versão do package.json', async () => {
  const r = await h.req('GET', '/health');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.status, 'ok');
  assert.strictEqual(r.corpo.versao, pacote.version);
});
