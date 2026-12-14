// Auditoria final (B5): a análise de padrões da IA agrupa os achados por mês no mesmo fuso do dashboard (America/Fortaleza).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const fake = require('./fake-ollama');

let token; let ollama;
before(async () => {
  await h.iniciar();
  ollama = await fake.criar();
  process.env.OLLAMA_URL = ollama.url;
  process.env.OLLAMA_TIMEOUT_MS = '1000';
  ({ token } = await h.novoUsuario());
  const org = await h.novoOrgao(token, 'Prefeitura Fuso', 'Prefeitura');
  // criado_em é guardado em UTC. Fortaleza = UTC-3.
  const casos = [
    ['2026-11-01 02:30:00', 'Achado 31/10 às 23:30 em Fortaleza'], // 01/11 em UTC, mas ainda é outubro em Fortaleza
    ['2026-11-01 03:00:00', 'Achado 01/11 às 00:00 em Fortaleza'], // novembro nos dois fusos
    ['2026-10-31 23:30:00', 'Achado 31/10 às 20:30 em Fortaleza'], // outubro nos dois fusos
  ];
  for (const [utc, titulo] of casos) {
    const a = await h.novoAchado(token, org.id, { titulo });
    h.db.prepare('UPDATE achados SET criado_em = ? WHERE id = ?').run(utc, a.id);
  }
});
after(async () => { await ollama.fechar(); await h.encerrar(); });

test('padrões da IA contam o mês em America/Fortaleza na virada do mês (31/10 23:30 em Fortaleza é outubro)', async () => {
  ollama.modo = 'ok';
  ollama.resposta = 'Concentração: Achados concentrados em poucos órgãos [1].';
  const r = await h.req('GET', '/ia/padroes', { token });
  assert.strictEqual(r.status, 200, r.texto);
  assert.deepStrictEqual(r.corpo.estatisticas.por_mes, { '2026-10': 2, '2026-11': 1 });
});

test('os meses dos padrões da IA coincidem com os do gráfico mensal do dashboard', async () => {
  const dash = (await h.req('GET', '/dashboard', { token })).corpo.por_mes;
  const doDashboard = Object.fromEntries(dash.map((m) => [m.mes, m.abertos]));
  const padroes = (await h.req('GET', '/ia/padroes', { token })).corpo.estatisticas.por_mes;
  assert.deepStrictEqual(padroes, doDashboard);
});
