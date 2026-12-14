// Sprint VI — tela "Qualidade da IA": endpoint só para administrador, taxas de aceitação por tipo e último benchmark.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('./helpers');

let admin; let auditor;
const arquivo = path.join(os.tmpdir(), `saac_avaliacao_${process.pid}.json`);

before(async () => {
  await h.iniciar();
  process.env.SAAC_AVALIACAO_JSON = arquivo;
  admin = await h.novoUsuario('Admin');
  auditor = await h.novoUsuario('Auditor');
});
after(async () => { fs.rmSync(arquivo, { force: true }); delete process.env.SAAC_AVALIACAO_JSON; await h.encerrar(); });

const uso = (usuario, tipo, resultado, ms, detalhe = null, modelo = 'llama3.2:3b') => h.db.prepare(
  'INSERT INTO ia_uso (usuario_id, tipo, modelo, tempo_ms, resultado, detalhe) VALUES (?, ?, ?, ?, ?, ?)'
).run(usuario.usuario.id, tipo, modelo, ms, resultado, detalhe ? JSON.stringify(detalhe) : null);

test('só o administrador vê a qualidade da IA (auditor 403, sem token 401)', async () => {
  assert.strictEqual((await h.req('GET', '/ia/qualidade')).status, 401);
  assert.strictEqual((await h.req('GET', '/ia/qualidade', { token: auditor.token })).status, 403);
  assert.strictEqual((await h.req('GET', '/ia/qualidade', { token: admin.token })).status, 200);
});

test('sem uso nem benchmark: zeros, taxas nulas e benchmark null', async () => {
  const r = (await h.req('GET', '/ia/qualidade', { token: admin.token })).corpo;
  assert.strictEqual(r.geral.total_usos, 0);
  assert.strictEqual(r.geral.taxa_aceitacao, null);
  assert.strictEqual(r.benchmark, null);
  assert.deepStrictEqual(r.por_tipo.map((t) => t.tipo), ['recomendacao', 'padroes', 'severidade', 'prazo', 'importacao', 'pergunta', 'relatorio']);
  assert.ok(r.modelo_atual.modelo);
});

test('taxas de aceitação/descarte por tipo, tempo médio e confiança da severidade', async () => {
  uso(admin, 'severidade', 'aceita', 1000, { confianca: 'alta' });
  uso(admin, 'severidade', 'aceita', 2000, { confianca: 'alta' });
  uso(admin, 'severidade', 'descartada', 3000, { confianca: 'baixa' });
  uso(admin, 'severidade', 'pendente', 4000, { confianca: 'baixa' });
  uso(admin, 'recomendacao', 'descartada', 500);
  uso(admin, 'importacao', 'aceita', 700, null, 'llama3.1:8b');
  const r = (await h.req('GET', '/ia/qualidade', { token: admin.token })).corpo;
  const sev = r.por_tipo.find((t) => t.tipo === 'severidade');
  assert.deepStrictEqual([sev.total, sev.aceitas, sev.descartadas, sev.pendentes], [4, 2, 1, 1]);
  assert.strictEqual(sev.taxa_aceitacao, 67); // 2 de 3 decididas
  assert.strictEqual(sev.taxa_descarte, 33);
  assert.strictEqual(sev.tempo_medio_ms, 2500);
  assert.strictEqual(r.por_tipo.find((t) => t.tipo === 'recomendacao').taxa_aceitacao, 0);
  assert.strictEqual(r.por_tipo.find((t) => t.tipo === 'prazo').taxa_aceitacao, null);
  assert.strictEqual(r.geral.total_usos, 6);
  assert.strictEqual(r.geral.aceitas, 3);
  assert.strictEqual(r.geral.taxa_aceitacao, 60);
  assert.strictEqual(r.severidade_por_confianca.alta.taxa_aceitacao, 100);
  assert.strictEqual(r.severidade_por_confianca.baixa.taxa_aceitacao, 0);
  assert.deepStrictEqual(r.por_modelo.map((m) => m.modelo).sort(), ['llama3.1:8b', 'llama3.2:3b']);
  assert.strictEqual((await h.req('GET', '/ia/metricas', { token: auditor.token })).corpo.por_tipo.importacao, 1);
});

test('último benchmark: lido do arquivo gravado por npm run ia:avaliar; arquivo corrompido é ignorado', async () => {
  fs.writeFileSync(arquivo, JSON.stringify({
    gerado_em: '2026-12-14T10:00:00.000Z', itens: 48, k: 5, maquina: 'Teste',
    escolhido: { modelo: 'llama3.1:8b', criterio: 'x' },
    knn: { acuracia: 70.8, erro_ordinal_medio: 0.4, tempo_medio_ms: 30 },
    modelos: { 'llama3.1:8b': {
      llm: { acuracia: 60, erro_ordinal_medio: 0.5, tempo_medio_ms: 9000, taxa_invalida: 0 },
      hibrido: { acuracia: 81.3, erro_ordinal_medio: 0.2, tempo_medio_ms: 9500, taxa_invalida: 2.1 },
    } },
  }));
  const b = (await h.req('GET', '/ia/qualidade', { token: admin.token })).corpo.benchmark;
  assert.strictEqual(b.itens, 48);
  assert.strictEqual(b.escolhido.modelo, 'llama3.1:8b');
  assert.deepStrictEqual(b.resumo.map((x) => `${x.modelo}|${x.modo}|${x.acuracia}`), ['— (sem LLM)|knn|70.8', 'llama3.1:8b|llm|60', 'llama3.1:8b|hibrido|81.3']);
  fs.writeFileSync(arquivo, '{ isto não é json');
  assert.strictEqual((await h.req('GET', '/ia/qualidade', { token: admin.token })).corpo.benchmark, null);
});
