// Regras de negócio dos achados: máquina de estados, SLA e pontuação de risco (relógio fixado nos testes).
const h = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const relogio = require('../services/relogio');
const regras = require('../services/regras');

let admin;
let sequencia = 0;

before(async () => {
  await h.iniciar();
  admin = await h.novoUsuario('Administrador');
});
after(() => { relogio.definirRelogio(); return h.encerrar(); });

const fixarDia = (dia) => relogio.definirRelogio(() => new Date(`${dia}T15:00:00Z`));
const orgaoNovo = () => { sequencia += 1; return h.novoOrgao(admin.token, `Órgão das regras ${sequencia}`); };
async function achadoNovo(extra = {}) {
  const orgao = await orgaoNovo();
  return h.novoAchado(admin.token, orgao.id, extra);
}
const buscar = async (id) => (await h.req('GET', `/achados/${id}`, { token: admin.token })).corpo.achado;
const mover = (id, status, extra) => h.mudarStatus(admin.token, id, status, extra);
const MOTIVO = 'Justificativa registrada pelo auditor';

// Leva um achado novo até o status desejado só por transições válidas
async function achadoEm(status) {
  const a = await achadoNovo();
  if (status === 'Em aberto') return a;
  await mover(a.id, 'Em análise');
  if (status !== 'Em análise') await mover(a.id, status, { motivo: MOTIVO });
  return buscar(a.id);
}

test('F2.CA8 — só as transições previstas são aceitas; as demais recebem 409 com a lista do que é permitido', async () => {
  const todos = ['Em aberto', 'Em análise', 'Implementado', 'Rejeitado'];
  const validas = { 'Em aberto': ['Em análise'], 'Em análise': ['Implementado', 'Rejeitado', 'Em aberto'], 'Implementado': ['Em análise'], 'Rejeitado': ['Em análise'] };
  assert.deepStrictEqual(regras.TRANSICOES, validas);
  for (const de of todos) {
    for (const para of todos.filter((s) => s !== de)) {
      const a = await achadoEm(de);
      assert.strictEqual(a.status, de);
      const r = await mover(a.id, para, { motivo: MOTIVO });
      if (validas[de].includes(para)) {
        assert.strictEqual(r.status, 200, `${de} → ${para}`);
        assert.strictEqual(r.corpo.achado.status, para);
      } else {
        assert.strictEqual(r.status, 409, `${de} → ${para}`);
        assert.match(r.corpo.erro, /Transição inválida/);
        assert.ok(r.corpo.erro.includes(validas[de].join(', ')), r.corpo.erro);
        assert.strictEqual((await buscar(a.id)).status, de, 'nada muda');
      }
    }
  }
});

test('F2.CA9 — achado novo não nasce encerrado', async () => {
  const orgao = await orgaoNovo();
  for (const status of ['Implementado', 'Rejeitado']) {
    const r = await h.req('POST', '/achados', { token: admin.token, body: { titulo: 'Achado encerrado', descricao: 'x', severidade: 'Alto', orgao_id: orgao.id, status } });
    assert.strictEqual(r.status, 409);
  }
});

test('F2.CA10 — rejeitar e reabrir exigem motivo de 10 a 500 caracteres, que fica na auditoria', async () => {
  const a = await achadoEm('Em análise');
  for (const motivo of [undefined, '', 'curta', '   123456789   ', 'x'.repeat(501), 12345678901]) {
    const r = await mover(a.id, 'Rejeitado', { motivo });
    assert.strictEqual(r.status, 400, `motivo ${String(motivo).slice(0, 20)}`);
  }
  const ok = await mover(a.id, 'Rejeitado', { motivo: '1234567890' }); // exatamente 10
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.corpo.achado.motivo_status, '1234567890');

  assert.strictEqual((await mover(a.id, 'Em análise')).status, 400, 'reabrir sem motivo');
  const reaberto = await mover(a.id, 'Em análise', { motivo: 'Surgiu documento novo' });
  assert.strictEqual(reaberto.status, 200);
  const trilha = (await h.req('GET', `/achados/${a.id}/auditoria`, { token: admin.token })).corpo.auditoria;
  assert.deepStrictEqual(trilha.filter((i) => i.motivo).map((i) => i.motivo), ['Surgiu documento novo', '1234567890']);

  const longo = await mover(a.id, 'Rejeitado', { motivo: 'y'.repeat(500) });
  assert.strictEqual(longo.status, 200, '500 caracteres é aceito');
});

test('F2.CA11 — Implementado só com todos os planos concluídos (sem planos é permitido)', async () => {
  const semPlanos = await achadoEm('Em análise');
  assert.strictEqual((await mover(semPlanos.id, 'Implementado')).status, 200);

  const a = await achadoEm('Em análise');
  const criar = async () => (await h.req('POST', `/achados/${a.id}/planos`, { token: admin.token, body: { descricao: 'Plano de correção', responsavel: 'Maria Silva', prazo: '2099-01-01' } })).corpo.plano;
  const concluir = (p) => h.req('PUT', `/planos/${p.id}`, { token: admin.token, body: { descricao: p.descricao, responsavel: p.responsavel, prazo: p.prazo, status: 'Concluído' } });
  const p1 = await criar();
  const p2 = await criar();
  await concluir(p1);
  const bloqueado = await mover(a.id, 'Implementado');
  assert.strictEqual(bloqueado.status, 409);
  assert.match(bloqueado.corpo.erro, /1 plano\(s\) de ação ainda não concluído/);
  await concluir(p2);
  const liberado = await mover(a.id, 'Implementado');
  assert.strictEqual(liberado.status, 200);
  assert.ok(liberado.corpo.achado.resolvido_em);
});

test('F2.CA12 — desfazer continua funcionando com a máquina de estados e restaura a data de resolução', async () => {
  fixarDia('2026-03-10');
  const a = await achadoEm('Implementado');
  const resolvido = a.resolvido_em;
  assert.strictEqual(resolvido, '2026-03-10 15:00:00');
  relogio.definirRelogio();

  await mover(a.id, 'Em análise', { motivo: 'Reabertura para revisão' });
  assert.strictEqual((await buscar(a.id)).resolvido_em, null);
  const r = await h.req('POST', `/achados/${a.id}/desfazer`, { token: admin.token });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.achado.status, 'Implementado');
  assert.ok(r.corpo.achado.resolvido_em, 'a data de resolução volta');
  // desfazer de novo volta a "Em análise", sem passar pelas transições
  const r2 = await h.req('POST', `/achados/${a.id}/desfazer`, { token: admin.token });
  assert.strictEqual(r2.corpo.achado.status, 'Em análise');
  assert.strictEqual(r2.corpo.achado.resolvido_em, null);

  // se surgir um plano pendente, o desfazer não pode recriar um "Implementado" inconsistente
  await mover(a.id, 'Implementado');
  await mover(a.id, 'Em análise', { motivo: 'Reabertura para novo plano' });
  await h.req('POST', `/achados/${a.id}/planos`, { token: admin.token, body: { descricao: 'Plano novo pendente', responsavel: 'Maria Silva', prazo: '2099-01-01' } });
  const bloqueado = await h.req('POST', `/achados/${a.id}/desfazer`, { token: admin.token });
  assert.strictEqual(bloqueado.status, 409);
  assert.strictEqual((await buscar(a.id)).status, 'Em análise');
});

test('F2.CA13 — prazo limite por severidade (15, 30, 60 e 90 dias), recalculado se a severidade mudar', async () => {
  fixarDia('2026-01-10');
  const esperado = { 'Crítico': '2026-01-25', 'Alto': '2026-02-09', 'Médio': '2026-03-11', 'Baixo': '2026-04-10' };
  for (const [severidade, limite] of Object.entries(esperado)) {
    assert.strictEqual((await achadoNovo({ severidade })).prazo_limite, limite, severidade);
  }
  const a = await achadoNovo({ severidade: 'Baixo' });
  fixarDia('2026-02-01'); // a contagem continua a partir da abertura, não da edição
  const { titulo, descricao, orgao_id, status } = a;
  const r = await h.req('PUT', `/achados/${a.id}`, { token: admin.token, body: { titulo, descricao, orgao_id, status, severidade: 'Crítico' } });
  assert.strictEqual(r.corpo.achado.prazo_limite, '2026-01-25');
  assert.strictEqual(r.corpo.achado.situacao_prazo, 'Atrasado');
  relogio.definirRelogio();
});

test('F2.CA14 — indicador de prazo nas fronteiras de 7 dias e atraso, com filtro de atrasados', async () => {
  fixarDia('2026-01-10');
  const a = await achadoNovo({ titulo: 'Achado das fronteiras', severidade: 'Alto' }); // limite 09/02
  const casos = [
    ['2026-02-01', 'No prazo', 8, 0],
    ['2026-02-02', 'Vence em até 7 dias', 7, 0],
    ['2026-02-09', 'Vence em até 7 dias', 0, 0],
    ['2026-02-10', 'Atrasado', -1, 1],
    ['2026-02-19', 'Atrasado', -10, 10],
  ];
  const atrasados = async () => (await h.req('GET', '/achados?atrasados=1&q=fronteiras', { token: admin.token })).corpo.total;
  for (const [dia, situacao, restantes, atraso] of casos) {
    fixarDia(dia);
    const atual = await buscar(a.id);
    assert.deepStrictEqual([atual.situacao_prazo, atual.dias_restantes, atual.dias_atraso], [situacao, restantes, atraso], dia);
    assert.strictEqual(await atrasados(), atraso > 0 ? 1 : 0, `filtro em ${dia}`);
  }
  const csv = await h.req('GET', '/achados/exportar.csv?atrasados=1&q=fronteiras', { token: admin.token });
  assert.match(csv.texto, /;09\/02\/2026;10;\r\n/);

  // encerrado não conta como atrasado
  await mover(a.id, 'Em análise');
  await mover(a.id, 'Implementado');
  assert.strictEqual((await buscar(a.id)).situacao_prazo, null);
  assert.strictEqual(await atrasados(), 0);
  assert.strictEqual((await h.req('GET', '/achados?atrasados=sim', { token: admin.token })).status, 400);
  relogio.definirRelogio();
});

test('o dia do prazo segue o fuso de Fortaleza', () => {
  // 02:00 UTC de 11/01 ainda é 10/01 em Fortaleza
  assert.strictEqual(regras.prazoLimite('Crítico', '2026-01-11 02:00:00'), '2026-01-25');
});

test('F2.CA15 — pontuação de risco: peso da severidade vezes o agravante de outros achados abertos, com teto 2,0', async () => {
  const orgao = await orgaoNovo();
  const criar = (severidade) => h.novoAchado(admin.token, orgao.id, { severidade });
  const critico = await criar('Crítico');
  assert.strictEqual(critico.risco, 8, 'sozinho: peso × 1');
  const medio = await criar('Médio');
  assert.strictEqual((await buscar(medio.id)).risco, 3.75, '3 × 1,25');
  assert.strictEqual((await buscar(critico.id)).risco, 10, '8 × 1,25');
  for (let i = 0; i < 3; i += 1) await criar('Baixo');
  assert.strictEqual((await buscar(critico.id)).risco, 16, '4 outros: 8 × 2,0');
  await criar('Baixo');
  await criar('Baixo');
  assert.strictEqual((await buscar(critico.id)).risco, 16, 'teto: não passa de 2,0');

  // encerrados não pontuam nem agravam
  const alto = await criar('Alto');
  await mover(alto.id, 'Em análise');
  await mover(alto.id, 'Rejeitado', { motivo: MOTIVO });
  assert.strictEqual((await buscar(alto.id)).risco, null);

  const lista = (await h.req('GET', `/achados?orgao_id=${orgao.id}&ordem=risco&limite=100`, { token: admin.token })).corpo.dados;
  assert.deepStrictEqual(lista.slice(0, 2).map((a) => a.risco), [16, 6], 'maior risco primeiro');
  assert.strictEqual(lista.at(-1).risco, null, 'encerrados no fim');
  assert.strictEqual((await h.req('GET', '/achados?ordem=nome', { token: admin.token })).status, 400);
});
