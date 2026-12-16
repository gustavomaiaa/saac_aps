process.env.TRUST_PROXY = '1';
const h = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

before(() => {
  process.env.LOGIN_MAX_TENTATIVAS = '2';
  process.env.LOGIN_MAX_TENTATIVAS_IP = '2';
  return h.iniciar();
});
after(() => h.encerrar());

test('com TRUST_PROXY=1 o bloqueio de login usa o IP informado pelo proxy', async () => {
  const tentar = (ip) => h.req('POST', '/auth/login', {
    body: { email: 'ninguem@teste.local', senha: 'errada123' },
    headers: { 'X-Forwarded-For': ip },
  });
  assert.strictEqual((await tentar('203.0.113.1')).status, 401);
  assert.strictEqual((await tentar('203.0.113.1')).status, 401);
  assert.strictEqual((await tentar('203.0.113.1')).status, 429);
  assert.strictEqual((await tentar('203.0.113.2')).status, 401);
});

test('sem TRUST_PROXY (ou com valor inválido) o X-Forwarded-For é ignorado', () => {
  for (const valor of ['', '0', 'abc']) {
    const r = spawnSync(process.execPath, ['-e', "process.stdout.write(String(require('./server').get('trust proxy')))"], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, TRUST_PROXY: valor, SAAC_DB_PATH: ':memory:', NODE_ENV: 'test' },
      encoding: 'utf8',
    });
    assert.strictEqual(r.stdout, 'false', `TRUST_PROXY=${JSON.stringify(valor)}: ${r.stderr}`);
  }
});
