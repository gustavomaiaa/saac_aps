const h = require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { validarUrlOllama, ErroIALocal, HOSTS_PERMITIDOS } = require('../services/iaLocal');
const { validarConfiguracao } = require('../config');
const ia = require('../services/ia');

test('trava: aceita apenas localhost, 127.0.0.1 e host.docker.internal (com porta, http ou https)', () => {
  assert.deepStrictEqual(HOSTS_PERMITIDOS, ['localhost', '127.0.0.1', 'host.docker.internal']);
  assert.strictEqual(validarUrlOllama('http://localhost:11434'), 'http://localhost:11434');
  assert.strictEqual(validarUrlOllama('http://127.0.0.1:11434/'), 'http://127.0.0.1:11434');
  assert.strictEqual(validarUrlOllama('http://host.docker.internal:11434'), 'http://host.docker.internal:11434');
  assert.strictEqual(validarUrlOllama('https://localhost:8443'), 'https://localhost:8443');
  assert.strictEqual(validarUrlOllama(undefined), 'http://localhost:11434'); // padrão
  assert.strictEqual(validarUrlOllama('  '), 'http://localhost:11434');
});

test('trava: recusa hosts externos, truques de URL, protocolos estranhos e lixo — com mensagem clara', () => {
  const ruins = [
    'http://api.openai.com', 'https://ollama.exemplo.com:11434', 'http://192.168.0.10:11434', 'http://10.0.0.5:11434',
    'http://localhost.evil.com', 'http://evil.com/localhost', 'http://localhost@evil.com', 'http://127.0.0.1.evil.com',
    'http://[::1]:11434', 'http://0.0.0.0:11434', 'ftp://localhost:11434', 'file:///etc/passwd', 'localhost:11434', 'lixo',
    'http://user:senha@localhost:11434',
  ];
  for (const ruim of ruins) {
    assert.throws(() => validarUrlOllama(ruim), (e) => e instanceof ErroIALocal && /OLLAMA_URL/.test(e.message) && /local/i.test(e.message), ruim);
  }
  assert.throws(() => validarUrlOllama('http://api.openai.com'), /não é local/);
});

test('inicialização: a configuração do servidor recusa OLLAMA_URL externa e aceita a local', () => {
  const base = { JWT_SECRET: 'x'.repeat(40), NODE_ENV: 'test' };
  assert.doesNotThrow(() => validarConfiguracao({ ...base, OLLAMA_URL: 'http://localhost:11434' }));
  assert.doesNotThrow(() => validarConfiguracao({ ...base }));
  assert.throws(() => validarConfiguracao({ ...base, OLLAMA_URL: 'https://api.externa.com' }), /api\.externa\.com.*100% local|100% local.*api\.externa\.com|não é local/s);
});

test('inicialização: o processo do servidor termina com código 1 e mensagem clara se OLLAMA_URL for externa', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: '0', JWT_SECRET: 'a'.repeat(48), OLLAMA_URL: 'https://api.externa.com', NODE_ENV: 'production' },
    encoding: 'utf8', timeout: 15000,
  });
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /Configuração inválida/);
  assert.match(r.stderr, /OLLAMA_URL/);
  assert.match(r.stderr, /localhost, 127\.0\.0\.1, host\.docker\.internal/);
});

test('em tempo de execução: com OLLAMA_URL externa nenhuma chamada de rede é feita (503 claro), nem para status', async () => {
  const original = process.env.OLLAMA_URL;
  const fetchOriginal = global.fetch;
  const chamadas = [];
  global.fetch = async (...args) => { chamadas.push(args); throw new Error('rede não deveria ser usada'); };
  process.env.OLLAMA_URL = 'https://api.externa.com';
  try {
    await assert.rejects(() => ia.gerar('oi'), (e) => e instanceof ia.ErroIA && e.status === 503 && /não é local/.test(e.message));
    await assert.rejects(() => ia.embedding('oi'), (e) => e instanceof ia.ErroIA && e.status === 503);
    const st = await ia.status();
    assert.strictEqual(st.disponivel, false);
    assert.match(st.mensagem, /não é local/);
    assert.strictEqual(chamadas.length, 0, 'nenhum fetch deveria ter sido feito');
  } finally {
    process.env.OLLAMA_URL = original;
    global.fetch = fetchOriginal;
  }
});

test('chamadas ao Ollama recusam redirecionamento (um host local não pode mandar os dados para fora)', async () => {
  const fetchOriginal = global.fetch;
  let opcoes;
  global.fetch = async (url, o) => {
    opcoes = { url, ...o };
    return { status: 200, ok: true, text: async () => JSON.stringify({ response: 'ok', model: 'm' }) };
  };
  try {
    await ia.gerar('oi');
    assert.strictEqual(opcoes.redirect, 'error');
    assert.match(opcoes.url, /^http:\/\/127\.0\.0\.1:1\/api\/generate$/);
  } finally {
    global.fetch = fetchOriginal;
  }
});

test('envia keep_alive, num_ctx e o JSON Schema (saída estruturada) ao Ollama', async () => {
  const fetchOriginal = global.fetch;
  const ambiente = { ...process.env };
  const corpos = [];
  global.fetch = async (url, o) => {
    corpos.push(JSON.parse(o.body));
    return { status: 200, ok: true, text: async () => JSON.stringify({ response: '{"a":1}', model: 'm', eval_count: 12 }) };
  };
  try {
    process.env.OLLAMA_KEEP_ALIVE = '45m';
    process.env.OLLAMA_NUM_CTX = '8192';
    const schema = { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'] };
    const r = await ia.gerar('oi', { schema });
    assert.strictEqual(corpos[0].keep_alive, '45m');
    assert.strictEqual(corpos[0].options.num_ctx, 8192);
    assert.deepStrictEqual(corpos[0].format, schema);
    assert.strictEqual(r.tokens, 12);
    await ia.gerar('oi', { json: true });
    assert.strictEqual(corpos[1].format, 'json');
    delete process.env.OLLAMA_KEEP_ALIVE;
    delete process.env.OLLAMA_NUM_CTX;
    await ia.gerar('oi');
    assert.strictEqual(corpos[2].keep_alive, '30m');
    assert.strictEqual(corpos[2].options.num_ctx, 4096);
    assert.strictEqual(corpos[2].format, undefined);
  } finally {
    global.fetch = fetchOriginal;
    process.env.OLLAMA_KEEP_ALIVE = ambiente.OLLAMA_KEEP_ALIVE ?? '';
    process.env.OLLAMA_NUM_CTX = ambiente.OLLAMA_NUM_CTX ?? '';
    if (!ambiente.OLLAMA_KEEP_ALIVE) delete process.env.OLLAMA_KEEP_ALIVE;
    if (!ambiente.OLLAMA_NUM_CTX) delete process.env.OLLAMA_NUM_CTX;
  }
});

test('código-fonte: só services/ia.js faz chamadas de rede e nenhum endereço externo está escrito no código', () => {
  const raiz = path.join(__dirname, '..', '..');
  const arquivos = [];
  const varrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'tests', '.git', 'memento'].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) varrer(p);
      else if (/\.(js|html)$/.test(e.name)) arquivos.push(p);
    }
  };
  varrer(path.join(raiz, 'backend'));
  varrer(path.join(raiz, 'frontend'));
  const rede = /\b(fetch|XMLHttpRequest|axios|got|node-fetch|undici|http\.request|https\.request|net\.connect|WebSocket|sendBeacon)\s*\(/;
  const permitidos = new Set(['localhost', '127.0.0.1', 'host.docker.internal']);
  const dependencias = JSON.parse(fs.readFileSync(path.join(raiz, 'backend', 'package.json'), 'utf8')).dependencies;
  for (const nome of ['axios', 'node-fetch', 'got', 'undici', 'request', 'superagent']) assert.ok(!(nome in dependencias), `dependência de rede: ${nome}`);
  for (const arq of arquivos) {
    const rel = path.relative(raiz, arq).replace(/\\/g, '/');
    const texto = fs.readFileSync(arq, 'utf8');
    if (rede.test(texto)) assert.ok(['backend/services/ia.js', 'frontend/js/config.js', 'frontend/js/achados.js', 'frontend/js/auditoria.js'].includes(rel) || /frontend\/js\//.test(rel), `${rel} faz chamada de rede`);
    if (rel.startsWith('backend/')) assert.ok(!rede.test(texto) || rel === 'backend/services/ia.js', `${rel} faz chamada de rede fora de services/ia.js`);
    for (const [, host] of texto.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
      assert.ok(permitidos.has(host), `${rel} cita endereço externo: ${host}`);
    }
  }
});

test('trava: o host "ollama" só é aceito dentro do container (SAAC_EM_DOCKER=1)', () => {
  const docker = { SAAC_EM_DOCKER: '1' };
  assert.strictEqual(validarUrlOllama('http://ollama:11434', docker), 'http://ollama:11434');
  assert.strictEqual(validarUrlOllama('http://ollama:11434/', docker), 'http://ollama:11434');
  for (const env of [{}, { SAAC_EM_DOCKER: '0' }, { SAAC_EM_DOCKER: '' }]) {
    assert.throws(() => validarUrlOllama('http://ollama:11434', env), /não é local/);
  }
});

test('trava: dentro do container, hosts externos e nomes parecidos com "ollama" continuam recusados', () => {
  const docker = { SAAC_EM_DOCKER: '1' };
  const ruins = [
    'http://ollama.com', 'https://ollama.exemplo.com:11434', 'http://ollama.evil.com', 'http://evil-ollama:11434', 'http://ollama2:11434',
    'http://ollama@evil.com', 'http://user:senha@ollama:11434', 'http://api.openai.com', 'http://192.168.0.10:11434', 'http://172.18.0.3:11434',
  ];
  for (const ruim of ruins) {
    assert.throws(() => validarUrlOllama(ruim, docker), (e) => e instanceof ErroIALocal, ruim);
  }
});

test('inicialização: a configuração aceita http://ollama:11434 só com SAAC_EM_DOCKER=1', () => {
  const base = { JWT_SECRET: 'x'.repeat(40), NODE_ENV: 'test', OLLAMA_URL: 'http://ollama:11434' };
  assert.doesNotThrow(() => validarConfiguracao({ ...base, SAAC_EM_DOCKER: '1' }));
  assert.throws(() => validarConfiguracao(base), /não é local/);
});
