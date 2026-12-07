// Indicadores do dashboard conferidos com um conjunto de dados conhecido (relógio fixado).
const h = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const relogio = require('../services/relogio');

let token;
const fixarDia = (dia) => relogio.definirRelogio(() => new Date(`${dia}T15:00:00Z`));

before(async () => {
  await h.iniciar();
  ({ token } = await h.novoUsuario('Administrador'));
});
after(() => { relogio.definirRelogio(); return h.encerrar(); });

const dashboard = async () => (await h.req('GET', '/dashboard', { token })).corpo;

test('dashboard sem dados: indicadores vazios, sem divisão por zero', async () => {
  const d = await dashboard();
  assert.deepStrictEqual(
    [d.atrasados, d.taxa_resolucao, d.tempo_medio_resolucao_dias, d.planos_vencidos, d.por_mes],
    [0, null, null, 0, []],
  );
});

test('F2.CA16 — dashboard: atrasados, taxa de resolução, tempo médio, planos vencidos e abertos x resolvidos por mês', async () => {
  const orgao = await h.novoOrgao(token, 'Órgão do painel');
  const criar = async (dia, severidade) => {
    fixarDia(dia);
    const a = await h.novoAchado(token, orgao.id, { severidade });
    await h.mudarStatus(token, a.id, 'Em análise');
    return a;
  };
  const encerrar = async (a, dia, status) => {
    fixarDia(dia);
    await h.mudarStatus(token, a.id, status, { motivo: 'Encerrado no teste' });
  };

  const a1 = await criar('2026-01-05', 'Alto');
  const a2 = await criar('2026-01-20', 'Baixo');
  const a3 = await criar('2026-02-03', 'Médio');
  await criar('2026-02-10', 'Crítico'); // vence 25/02
  const comPlano = await criar('2026-03-01', 'Baixo');
  await encerrar(a1, '2026-01-15', 'Implementado'); // 10 dias
  await encerrar(a2, '2026-03-11', 'Implementado'); // 50 dias
  await encerrar(a3, '2026-02-04', 'Rejeitado');
  fixarDia('2026-03-02');
  await h.req('POST', `/achados/${comPlano.id}/planos`, { token, body: { descricao: 'Plano que vai vencer', responsavel: 'Maria Silva', prazo: '2026-03-05' } });

  fixarDia('2026-03-20');
  const d = await dashboard();
  assert.strictEqual(d.atrasados, 1);
  assert.strictEqual(d.taxa_resolucao, 50, '2 implementados de 4 achados não rejeitados');
  assert.strictEqual(d.tempo_medio_resolucao_dias, 30);
  assert.strictEqual(d.planos_vencidos, 1);
  assert.deepStrictEqual(d.por_mes, [
    { mes: '2026-01', abertos: 2, resolvidos: 1 },
    { mes: '2026-02', abertos: 2, resolvidos: 0 },
    { mes: '2026-03', abertos: 1, resolvidos: 1 },
  ]);
});
