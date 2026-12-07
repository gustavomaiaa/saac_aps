// Testes de aceitação da Sprint V: cada critério de docs/SPRINT_V.md tem um teste com o mesmo ID no nome.
// Tudo pela API, com banco em memória.
const h = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

let admin;
let ana; // auditora
let beto; // outro auditor
let sequencia = 0;

before(async () => {
  await h.iniciar();
  admin = await h.novoUsuario('Administrador');
  ana = await h.novoUsuario('Ana Auditora');
  beto = await h.novoUsuario('Beto Auditor');
});
after(() => h.encerrar());

// ---------- apoio ----------
const orgaoNovo = () => { sequencia += 1; return h.novoOrgao(admin.token, `Órgão de aceitação ${sequencia}`); };
async function achadoNovo(extra = {}) {
  const orgao = await orgaoNovo();
  return h.novoAchado(ana.token, orgao.id, extra);
}
const corpoAchado = (a, extra = {}) => ({
  titulo: a.titulo, descricao: a.descricao, severidade: a.severidade, status: a.status, orgao_id: a.orgao_id, ...extra,
});
const corpoPlano = (extra = {}) => ({ descricao: 'Designar fiscal de contrato', responsavel: 'Maria Silva', prazo: '2099-12-31', ...extra });
async function planoNovo(achado, extra = {}) {
  return (await h.req('POST', `/achados/${achado.id}/planos`, { token: ana.token, body: corpoPlano(extra) })).corpo.plano;
}
const acoes = (entidade, id) => h.db.prepare('SELECT acao FROM auditoria WHERE entidade = ? AND entidade_id = ? ORDER BY id')
  .all(entidade, id).map((l) => l.acao);

// ---------- F1 — Órgãos ----------
test('F1.CA1 — cadastrar órgão com nome e tipo válidos; inválidos recebem 400', async () => {
  const ok = await h.req('POST', '/orgaos', { token: admin.token, body: { nome: 'Secretaria de Obras', tipo: 'Secretaria' } });
  assert.strictEqual(ok.status, 201);
  assert.ok(ok.corpo.orgao.id);
  for (const body of [{ nome: 'ab', tipo: 'Secretaria' }, { nome: 'x'.repeat(151), tipo: 'Secretaria' }, { nome: 'Válido', tipo: 'Empresa' }, { nome: 'Sem tipo' }]) {
    assert.strictEqual((await h.req('POST', '/orgaos', { token: admin.token, body })).status, 400);
  }
});

test('F1.CA2 — listar com a quantidade de achados ativos e consultar um órgão', async () => {
  const orgao = await orgaoNovo();
  await h.novoAchado(ana.token, orgao.id);
  const apagado = await h.novoAchado(ana.token, orgao.id);
  await h.req('DELETE', `/achados/${apagado.id}`, { token: ana.token });
  const lista = await h.req('GET', '/orgaos', { token: beto.token });
  assert.strictEqual(lista.corpo.orgaos.find((o) => o.id === orgao.id).total_achados, 1);
  assert.strictEqual((await h.req('GET', `/orgaos/${orgao.id}`, { token: beto.token })).corpo.orgao.nome, orgao.nome);
});

test('F1.CA3 — editar nome e tipo', async () => {
  const orgao = await orgaoNovo();
  const r = await h.req('PUT', `/orgaos/${orgao.id}`, { token: admin.token, body: { nome: 'Autarquia Renomeada', tipo: 'Autarquia' } });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual([r.corpo.orgao.nome, r.corpo.orgao.tipo], ['Autarquia Renomeada', 'Autarquia']);
});

test('F1.CA4 — exclusão: livre sem achados, 409 com achado ativo, lógica com achados excluídos', async () => {
  const vazio = await orgaoNovo();
  assert.strictEqual((await h.req('DELETE', `/orgaos/${vazio.id}`, { token: admin.token })).status, 200);
  const orgao = await orgaoNovo();
  const achado = await h.novoAchado(ana.token, orgao.id);
  assert.strictEqual((await h.req('DELETE', `/orgaos/${orgao.id}`, { token: admin.token })).status, 409);
  await h.req('DELETE', `/achados/${achado.id}`, { token: ana.token });
  assert.strictEqual((await h.req('DELETE', `/orgaos/${orgao.id}`, { token: admin.token })).status, 200);
  assert.ok(h.db.prepare('SELECT excluido_em FROM orgaos WHERE id = ?').get(orgao.id).excluido_em);
  assert.strictEqual((await h.req('GET', `/orgaos/${orgao.id}`, { token: admin.token })).status, 404);
});

test('F1.CA5 — só o admin altera órgãos; auditor 403, sem login 401, leitura liberada', async () => {
  const orgao = await orgaoNovo();
  const body = { nome: 'Tentativa', tipo: 'Fundação' };
  assert.strictEqual((await h.req('POST', '/orgaos', { token: ana.token, body })).status, 403);
  assert.strictEqual((await h.req('PUT', `/orgaos/${orgao.id}`, { token: ana.token, body })).status, 403);
  assert.strictEqual((await h.req('DELETE', `/orgaos/${orgao.id}`, { token: ana.token })).status, 403);
  assert.strictEqual((await h.req('POST', '/orgaos', { body })).status, 401);
  assert.strictEqual((await h.req('GET', '/orgaos', { token: ana.token })).status, 200);
});

test('F1.CA6 — criar, editar e excluir órgão ficam na auditoria', async () => {
  const orgao = await orgaoNovo();
  await h.req('PUT', `/orgaos/${orgao.id}`, { token: admin.token, body: { nome: 'Outro nome', tipo: 'Fundação' } });
  await h.req('DELETE', `/orgaos/${orgao.id}`, { token: admin.token });
  assert.deepStrictEqual(acoes('orgao', orgao.id), ['criar', 'editar', 'excluir']);
});

// ---------- F2 — Achados ----------
test('F2.CA1 — cadastrar achado nasce "Em aberto"; dados inválidos recebem 400', async () => {
  const achado = await achadoNovo();
  assert.strictEqual(achado.status, 'Em aberto');
  const orgao = await orgaoNovo();
  const base = { titulo: 'Título válido', descricao: 'Descrição válida', severidade: 'Alto', orgao_id: orgao.id };
  for (const extra of [{ titulo: 'ab' }, { descricao: '   ' }, { severidade: 'Urgente' }, { orgao_id: 'abc' }, { titulo: undefined }]) {
    assert.strictEqual((await h.req('POST', '/achados', { token: ana.token, body: { ...base, ...extra } })).status, 400, JSON.stringify(extra));
  }
});

test('F2.CA2 — achado exige órgão existente (API e chave estrangeira)', async () => {
  const r = await h.req('POST', '/achados', { token: ana.token, body: { titulo: 'Sem órgão', descricao: 'Descrição', severidade: 'Alto', orgao_id: 999999 } });
  assert.strictEqual(r.status, 400);
  assert.match(r.corpo.erro, /Órgão informado não existe/);
  assert.throws(() => h.db.prepare("INSERT INTO achados (titulo, descricao, severidade, orgao_id, criado_por_id) VALUES ('t', 'd', 'Alto', 999999, 1)").run(), /FOREIGN KEY/);
});

test('F2.CA3 — filtros por órgão, severidade e status, busca, paginação e consulta', async () => {
  const orgao = await orgaoNovo();
  await h.novoAchado(ana.token, orgao.id, { titulo: 'Licitação irregular', severidade: 'Crítico' });
  await h.novoAchado(ana.token, orgao.id, { titulo: 'Diárias sem relatório', severidade: 'Baixo' });
  const q = async (s) => (await h.req('GET', `/achados?orgao_id=${orgao.id}${s}`, { token: beto.token })).corpo;
  assert.strictEqual((await q('')).total, 2);
  assert.strictEqual((await q(`&severidade=${encodeURIComponent('Crítico')}`)).total, 1);
  assert.strictEqual((await q(`&status=${encodeURIComponent('Em aberto')}`)).total, 2);
  assert.strictEqual((await q(`&q=${encodeURIComponent('diárias')}`)).total, 1);
  const pagina = await q('&limite=1&pagina=2');
  assert.deepStrictEqual([pagina.paginas, pagina.dados.length], [2, 1]);
  const um = await h.req('GET', `/achados/${pagina.dados[0].id}`, { token: beto.token });
  assert.strictEqual(um.corpo.achado.orgao_nome, orgao.nome);
});

test('F2.CA4 — editar achado; versão antiga recebe 409', async () => {
  const a = await achadoNovo();
  const ok = await h.req('PUT', `/achados/${a.id}`, { token: ana.token, body: corpoAchado(a, { titulo: 'Título revisado', versao: a.versao }) });
  assert.strictEqual(ok.status, 200);
  const velho = await h.req('PUT', `/achados/${a.id}`, { token: ana.token, body: corpoAchado(a, { titulo: 'Sobrescrita', versao: a.versao }) });
  assert.strictEqual(velho.status, 409);
  assert.strictEqual(velho.corpo.achado.titulo, 'Título revisado');
});

test('F2.CA5 — exclusão lógica: some das listas e o registro é preservado', async () => {
  const a = await achadoNovo();
  assert.strictEqual((await h.req('DELETE', `/achados/${a.id}`, { token: ana.token })).status, 200);
  assert.strictEqual((await h.req('GET', `/achados/${a.id}`, { token: ana.token })).status, 404);
  assert.strictEqual((await h.req('GET', `/achados?orgao_id=${a.orgao_id}`, { token: ana.token })).corpo.total, 0);
  assert.ok(h.db.prepare('SELECT excluido_em FROM achados WHERE id = ?').get(a.id).excluido_em);
});

test('F2.CA6 — só o autor ou o admin editam e excluem', async () => {
  const a = await achadoNovo();
  assert.strictEqual((await h.req('PUT', `/achados/${a.id}`, { token: beto.token, body: corpoAchado(a) })).status, 403);
  assert.strictEqual((await h.req('DELETE', `/achados/${a.id}`, { token: beto.token })).status, 403);
  assert.strictEqual((await h.req('PUT', `/achados/${a.id}`, { token: admin.token, body: corpoAchado(a) })).status, 200);
});

test('F2.CA7 — auditoria das ações e desfazer a última edição', async () => {
  const a = await achadoNovo();
  await h.req('PUT', `/achados/${a.id}`, { token: ana.token, body: corpoAchado(a, { titulo: 'Título alterado' }) });
  const d = await h.req('POST', `/achados/${a.id}/desfazer`, { token: ana.token });
  assert.strictEqual(d.corpo.achado.titulo, a.titulo);
  await h.req('DELETE', `/achados/${a.id}`, { token: ana.token });
  assert.deepStrictEqual(acoes('achado', a.id), ['criar', 'editar', 'restaurar', 'excluir']);
});

// ---------- F3 — Planos de ação ----------
test('F3.CA1 — criar plano com campos obrigatórios; nasce "Pendente"', async () => {
  const a = await achadoNovo();
  const r = await h.req('POST', `/achados/${a.id}/planos`, { token: ana.token, body: corpoPlano() });
  assert.strictEqual(r.status, 201);
  assert.deepStrictEqual([r.corpo.plano.achado_id, r.corpo.plano.status], [a.id, 'Pendente']);
  for (const campo of ['descricao', 'responsavel', 'prazo']) {
    assert.strictEqual((await h.req('POST', `/achados/${a.id}/planos`, { token: ana.token, body: corpoPlano({ [campo]: '' }) })).status, 400, campo);
  }
});

test('F3.CA2 — não existe plano sem achado (404 na API e FK no banco)', async () => {
  assert.strictEqual((await h.req('POST', '/achados/999999/planos', { token: ana.token, body: corpoPlano() })).status, 404);
  const a = await achadoNovo();
  await h.req('DELETE', `/achados/${a.id}`, { token: ana.token });
  assert.strictEqual((await h.req('POST', `/achados/${a.id}/planos`, { token: ana.token, body: corpoPlano() })).status, 404);
  assert.throws(() => h.db.prepare("INSERT INTO planos_acao (achado_id, descricao, responsavel, prazo) VALUES (999999, 'd', 'r', '2099-01-01')").run(), /FOREIGN KEY/);
});

test('F3.CA3 — listar os planos do achado e consultar um plano', async () => {
  const a = await achadoNovo();
  const p1 = await planoNovo(a, { prazo: '2099-06-30' });
  await planoNovo(a, { prazo: '2099-01-31' });
  const lista = await h.req('GET', `/achados/${a.id}/planos`, { token: beto.token });
  assert.strictEqual(lista.corpo.total, 2);
  assert.strictEqual(lista.corpo.planos[0].prazo, '2099-01-31', 'ordenados por prazo');
  assert.strictEqual((await h.req('GET', `/planos/${p1.id}`, { token: beto.token })).corpo.plano.prazo, '2099-06-30');
});

test('F3.CA4 — editar plano; versão antiga recebe 409', async () => {
  const p = await planoNovo(await achadoNovo());
  const body = corpoPlano({ descricao: 'Ação revisada', responsavel: 'João', status: 'Em andamento', versao: p.versao });
  const ok = await h.req('PUT', `/planos/${p.id}`, { token: ana.token, body });
  assert.deepStrictEqual([ok.status, ok.corpo.plano.status, ok.corpo.plano.responsavel], [200, 'Em andamento', 'João']);
  assert.strictEqual((await h.req('PUT', `/planos/${p.id}`, { token: ana.token, body })).status, 409);
});

test('F3.CA5 — exclusão lógica do plano', async () => {
  const a = await achadoNovo();
  const p = await planoNovo(a);
  assert.strictEqual((await h.req('DELETE', `/planos/${p.id}`, { token: ana.token })).status, 200);
  assert.strictEqual((await h.req('GET', `/achados/${a.id}/planos`, { token: ana.token })).corpo.total, 0);
  assert.strictEqual(h.db.prepare('SELECT excluido FROM planos_acao WHERE id = ?').get(p.id).excluido, 1);
});

test('F3.CA6 — só o autor do achado ou o admin alteram os planos', async () => {
  const a = await achadoNovo();
  const p = await planoNovo(a);
  assert.strictEqual((await h.req('POST', `/achados/${a.id}/planos`, { token: beto.token, body: corpoPlano() })).status, 403);
  assert.strictEqual((await h.req('PUT', `/planos/${p.id}`, { token: beto.token, body: corpoPlano({ status: 'Concluído' }) })).status, 403);
  assert.strictEqual((await h.req('DELETE', `/planos/${p.id}`, { token: beto.token })).status, 403);
  assert.strictEqual((await h.req('DELETE', `/planos/${p.id}`, { token: admin.token })).status, 200);
});

test('F3.CA7 — ações nos planos aparecem na auditoria do achado', async () => {
  const a = await achadoNovo();
  const p = await planoNovo(a);
  await h.req('PUT', `/planos/${p.id}`, { token: ana.token, body: corpoPlano({ status: 'Concluído' }) });
  await h.req('DELETE', `/planos/${p.id}`, { token: ana.token });
  const { auditoria } = (await h.req('GET', `/achados/${a.id}/auditoria`, { token: ana.token })).corpo;
  assert.deepStrictEqual(auditoria.filter((r) => r.entidade === 'plano').map((r) => r.acao), ['excluir', 'editar', 'criar']);
});

test('F3.CA8 — entradas inválidas recebem 400', async () => {
  const a = await achadoNovo();
  for (const extra of [{ descricao: 'abc' }, { responsavel: 'ab' }, { prazo: '2099-02-30' }, { prazo: '31/12/2099' }, { status: 'Feito' }]) {
    const r = await h.req('POST', `/achados/${a.id}/planos`, { token: ana.token, body: corpoPlano(extra) });
    assert.strictEqual(r.status, 400, JSON.stringify(extra));
  }
});

// ---------- o documento e os testes andam juntos ----------
test('todo critério de aceite de docs/SPRINT_V.md tem um teste com o mesmo ID', () => {
  const doc = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'SPRINT_V.md'), 'utf8');
  const criterios = [...doc.matchAll(/^- \*\*(F\d\.CA\d+)\*\*/gm)].map((m) => m[1]);
  const nomes = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js'))
    .flatMap((f) => [...fs.readFileSync(path.join(__dirname, f), 'utf8').matchAll(/^test\('(F\d\.CA\d+) /gm)].map((m) => m[1]));
  assert.ok(criterios.length >= 21, `esperados ao menos 21 critérios, há ${criterios.length}`);
  assert.deepStrictEqual(criterios.filter((c) => !nomes.includes(c)), [], 'critérios sem teste');
  assert.deepStrictEqual(nomes.filter((n) => !criterios.includes(n)), [], 'testes de critério que não existe no documento');
});
