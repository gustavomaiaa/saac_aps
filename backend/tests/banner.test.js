// Auditoria final (B9): o banner de inicialização lista todos os grupos de rotas da API (inclui planos e ranking).
const { test } = require('node:test');
const assert = require('node:assert');
const { linhasDeInicio } = require('../services/banner');

test('o banner de inicialização cita a porta e todas as rotas da API', () => {
  const texto = linhasDeInicio(3456).join('\n');
  assert.match(texto, /http:\/\/localhost:3456\/api\/health/);
  const esperadas = [
    '/api/auth/cadastro', '/api/auth/login', '/api/auth/verify',
    '/api/orgaos', '/api/orgaos/ranking', '/api/orgaos/:id/detalhe',
    '/api/achados', '/api/achados/exportar.csv', '/api/achados/:id/historico', '/api/achados/:id/desfazer', '/api/achados/:id/auditoria',
    '/api/achados/:id/planos', '/api/planos/:id',
    '/api/dashboard',
    '/api/ia/status', '/api/ia/recomendacao', '/api/ia/severidade', '/api/ia/prazo-plano', '/api/ia/semelhantes',
    '/api/ia/padroes', '/api/ia/uso/:id/resultado', '/api/ia/metricas',
  ];
  for (const rota of esperadas) assert.ok(texto.includes(rota), `banner não cita ${rota}`);
});

test('ao iniciar o servidor de verdade, a saída lista as rotas de planos e de ranking', async () => {
  const { spawn } = require('node:child_process');
  const os = require('node:os');
  const path = require('node:path');
  const fs = require('node:fs');
  const arquivo = path.join(os.tmpdir(), `saac_banner_${process.pid}.db`);
  const env = { ...process.env, PORT: '0', SAAC_DB_PATH: arquivo, JWT_SECRET: 'x'.repeat(40) + 'abcdefghij1234567890', CODIGO_CONVITE: 'convite-banner' };
  const filho = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env });
  try {
    const saida = await new Promise((resolve, reject) => {
      let texto = '';
      const limite = setTimeout(() => reject(new Error(`servidor não imprimiu o banner: ${texto}`)), 8000);
      filho.stdout.on('data', (c) => { texto += c; if (/\/api\/ia\/metricas/.test(texto)) { clearTimeout(limite); resolve(texto); } });
      filho.on('exit', (codigo) => reject(new Error(`servidor saiu (${codigo}): ${texto}`)));
    });
    for (const rota of ['/api/planos/:id', '/api/achados/:id/planos', '/api/orgaos/ranking', '/api/ia/prazo-plano']) {
      assert.ok(saida.includes(rota), `saída do servidor não cita ${rota}`);
    }
  } finally {
    filho.removeAllListeners('exit');
    filho.kill();
    await new Promise((r) => setTimeout(r, 200));
    ['', '-wal', '-shm', '-journal'].forEach((s) => fs.rmSync(arquivo + s, { force: true }));
  }
});
