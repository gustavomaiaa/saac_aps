const h = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert');

let admin; // primeiro usuário cadastrado
let ana; // auditora, dona do achado
let beto; // outro auditor
let achado;

before(async () => {
  await h.iniciar();
  admin = await h.novoUsuario('Administrador');
  ana = await h.novoUsuario('Ana Auditora');
  beto = await h.novoUsuario('Beto Auditor');
  const orgao = await h.novoOrgao(admin.token);
  achado = await h.novoAchado(ana.token, orgao.id);
});
after(() => h.encerrar());

const corpo = (extra = {}) => ({ descricao: 'Designar fiscal de contrato', responsavel: 'Maria Silva', prazo: '2099-12-31', ...extra });
const criar = (extra = {}, token = ana.token) => h.req('POST', `/achados/${achado.id}/planos`, { token, body: corpo(extra) });

test('planos exigem autenticação', async () => {
  assert.strictEqual((await h.req('GET', `/achados/${achado.id}/planos`)).status, 401);
  assert.strictEqual((await h.req('DELETE', '/planos/1')).status, 401);
});

test('rotas inexistentes continuam 404 (o router de planos não exige token para tudo)', async () => {
  assert.strictEqual((await h.req('GET', '/nao-existe')).status, 404);
  assert.strictEqual((await h.req('GET', '/health')).status, 200);
});

test('CRUD completo: criar, listar, buscar, editar e excluir (lógico)', async () => {
  const c = await criar();
  assert.strictEqual(c.status, 201);
  assert.strictEqual(c.corpo.plano.status, 'Pendente');
  assert.strictEqual(c.corpo.plano.achado_id, achado.id);
  assert.strictEqual(c.corpo.plano.versao, 1);
  const { id } = c.corpo.plano;

  const lista = await h.req('GET', `/achados/${achado.id}/planos`, { token: beto.token }); // leitura liberada
  assert.strictEqual(lista.corpo.total, 1);
  assert.strictEqual((await h.req('GET', `/planos/${id}`, { token: ana.token })).corpo.plano.responsavel, 'Maria Silva');

  const e = await h.req('PUT', `/planos/${id}`, { token: ana.token, body: corpo({ status: 'Em andamento', versao: 1 }) });
  assert.strictEqual(e.status, 200);
  assert.strictEqual(e.corpo.plano.status, 'Em andamento');
  assert.strictEqual(e.corpo.plano.versao, 2);

  assert.strictEqual((await h.req('DELETE', `/planos/${id}`, { token: ana.token })).status, 200);
  assert.strictEqual((await h.req('GET', `/planos/${id}`, { token: ana.token })).status, 404);
  assert.strictEqual((await h.req('GET', `/achados/${achado.id}/planos`, { token: ana.token })).corpo.total, 0);
  assert.strictEqual(h.db.prepare('SELECT excluido FROM planos_acao WHERE id = ?').get(id).excluido, 1, 'o registro é preservado');
});

test('edição com versão antiga devolve 409 e não sobrescreve', async () => {
  const { plano } = (await criar()).corpo;
  await h.req('PUT', `/planos/${plano.id}`, { token: ana.token, body: corpo({ status: 'Pendente', versao: 1, responsavel: 'Primeira' }) });
  const r = await h.req('PUT', `/planos/${plano.id}`, { token: ana.token, body: corpo({ status: 'Pendente', versao: 1, responsavel: 'Segunda' }) });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.corpo.versao_atual, 2);
  assert.strictEqual(r.corpo.plano.responsavel, 'Primeira');
});

test('validação de entrada responde 400', async () => {
  const casos = [
    { descricao: 'abc' }, { descricao: '' }, { descricao: 'x'.repeat(2001) }, { descricao: 123456 },
    { responsavel: 'ab' }, { responsavel: undefined }, { prazo: '31/12/2099' }, { prazo: '2099-02-30' }, { prazo: undefined },
    { status: 'Feito' },
  ];
  for (const caso of casos) {
    const r = await criar(caso);
    assert.strictEqual(r.status, 400, JSON.stringify(caso).slice(0, 60));
    assert.strictEqual(r.corpo.sucesso, false);
  }
  assert.strictEqual((await h.req('GET', '/planos/abc', { token: ana.token })).status, 400);
});

test('integridade: achado inexistente ou excluído responde 404 e a FK impede órfãos', async () => {
  assert.strictEqual((await h.req('POST', '/achados/99999/planos', { token: ana.token, body: corpo() })).status, 404);
  assert.throws(() => h.db.prepare("INSERT INTO planos_acao (achado_id, descricao, responsavel, prazo) VALUES (99999, 'x', 'y', '2099-01-01')").run(), /FOREIGN KEY/);
  assert.throws(() => h.db.prepare("UPDATE planos_acao SET status = 'Feito'").run(), /CHECK/);

  const orgao = await h.novoOrgao(admin.token, 'Órgão temporário');
  const outro = await h.novoAchado(ana.token, orgao.id);
  const { plano } = (await h.req('POST', `/achados/${outro.id}/planos`, { token: ana.token, body: corpo() })).corpo;
  await h.req('DELETE', `/achados/${outro.id}`, { token: ana.token });
  assert.strictEqual((await h.req('GET', `/planos/${plano.id}`, { token: ana.token })).status, 404);
  assert.strictEqual((await h.req('GET', `/achados/${outro.id}/planos`, { token: ana.token })).status, 404);
});

test('permissão: só o criador do achado ou o admin alteram planos', async () => {
  assert.strictEqual((await criar({}, beto.token)).status, 403);
  const { plano } = (await criar()).corpo;
  assert.strictEqual((await h.req('PUT', `/planos/${plano.id}`, { token: beto.token, body: corpo({ status: 'Concluído' }) })).status, 403);
  assert.strictEqual((await h.req('DELETE', `/planos/${plano.id}`, { token: beto.token })).status, 403);
  assert.strictEqual((await h.req('DELETE', `/planos/${plano.id}`, { token: admin.token })).status, 200);
});

test('auditoria do achado inclui criar, editar e excluir dos planos', async () => {
  const orgao = await h.novoOrgao(admin.token, 'Órgão da auditoria');
  const a = await h.novoAchado(ana.token, orgao.id);
  const { plano } = (await h.req('POST', `/achados/${a.id}/planos`, { token: ana.token, body: corpo() })).corpo;
  await h.req('PUT', `/planos/${plano.id}`, { token: ana.token, body: corpo({ status: 'Concluído' }) });
  await h.req('DELETE', `/planos/${plano.id}`, { token: admin.token });
  const { auditoria } = (await h.req('GET', `/achados/${a.id}/auditoria`, { token: ana.token })).corpo;
  assert.deepStrictEqual(auditoria.map((r) => `${r.entidade}:${r.acao}`), ['plano:excluir', 'plano:editar', 'plano:criar', 'achado:criar']);
  assert.ok(auditoria[1].mudancas.some((m) => m.campo === 'status' && m.depois === 'Concluído'));
});

test('criar, editar e excluir órgão ficam registrados na auditoria', async () => {
  const orgao = await h.novoOrgao(admin.token, 'Órgão auditado');
  await h.req('PUT', `/orgaos/${orgao.id}`, { token: admin.token, body: { nome: 'Órgão renomeado', tipo: 'Autarquia' } });
  await h.req('DELETE', `/orgaos/${orgao.id}`, { token: admin.token });
  const acoes = h.db.prepare("SELECT acao FROM auditoria WHERE entidade = 'orgao' AND entidade_id = ? ORDER BY id").all(orgao.id);
  assert.deepStrictEqual(acoes.map((l) => l.acao), ['criar', 'editar', 'excluir']);
});
