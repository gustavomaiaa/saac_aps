// Sprint VI — item N: Auditorias (CRUD, máquina de estados, regras de vínculo, permissões, indicadores, trilha).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');

let admin; let ana; let orgao; let outroOrgao;
before(async () => {
  await h.iniciar();
  admin = await h.novoUsuario('Administrador');
  ana = await h.novoUsuario('Ana Auditora');
  orgao = await h.novoOrgao(admin.token, 'Secretaria de Obras');
  outroOrgao = await h.novoOrgao(admin.token, 'Secretaria de Saúde');
});
after(() => h.encerrar());

const corpo = (extra = {}) => ({
  titulo: 'Auditoria de contratos 2025', escopo: 'Contratos de obras do exercício', periodo_inicio: '2025-01-01', periodo_fim: '2025-12-31',
  orgao_id: orgao.id, responsavel_id: ana.usuario.id, ...extra,
});
const criar = async (token = ana.token, extra = {}) => (await h.req('POST', '/auditorias', { token, body: corpo(extra) })).corpo.auditoria;
const obter = async (id, token = admin.token) => (await h.req('GET', `/auditorias/${id}`, { token })).corpo.auditoria;
// Edita só o status (o PUT é completo: reaproveita os campos atuais)
const mudar = (a, status, extra = {}, token = ana.token) => h.req('PUT', `/auditorias/${a.id}`, {
  token, body: { titulo: a.titulo, escopo: a.escopo, periodo_inicio: a.periodo_inicio, periodo_fim: a.periodo_fim, orgao_id: a.orgao_id,
    responsavel_id: a.responsavel_id, versao: a.versao, status, ...extra },
});
const plano = (token, achadoId) => h.req('POST', `/achados/${achadoId}/planos`, {
  token, body: { descricao: 'Regularizar o contrato', responsavel: 'Setor jurídico', prazo: '2099-12-31' },
});

test('autenticação: sem token todas as rotas respondem 401', async () => {
  assert.strictEqual((await h.req('GET', '/auditorias')).status, 401);
  assert.strictEqual((await h.req('POST', '/auditorias', { body: corpo() })).status, 401);
});

test('criar: admin e auditor cadastram; nasce Planejada, versão 1, com indicadores zerados', async () => {
  const r = await h.req('POST', '/auditorias', { token: ana.token, body: corpo() });
  assert.strictEqual(r.status, 201);
  const a = r.corpo.auditoria;
  assert.strictEqual(a.status, 'Planejada');
  assert.strictEqual(a.versao, 1);
  assert.strictEqual(a.orgao_nome, 'Secretaria de Obras');
  assert.strictEqual(a.responsavel_nome, 'Ana Auditora');
  assert.strictEqual(a.indicadores.total_achados, 0);
  assert.strictEqual(a.indicadores.percentual_resolvidos, null);
  assert.deepStrictEqual(a.transicoes_permitidas, ['Em execução', 'Cancelada']);
  assert.strictEqual((await h.req('POST', '/auditorias', { token: admin.token, body: corpo() })).status, 201);
});

test('criar: validações centrais (obrigatórios, período, tipos, órgão e responsável inexistentes) → 400', async () => {
  const ruim = (extra) => h.req('POST', '/auditorias', { token: ana.token, body: corpo(extra) });
  assert.strictEqual((await ruim({ titulo: '   ' })).status, 400);
  assert.strictEqual((await ruim({ titulo: 5 })).status, 400);
  assert.strictEqual((await ruim({ escopo: 'x'.repeat(5000) })).status, 400);
  assert.strictEqual((await ruim({ periodo_inicio: '31/12/2025' })).status, 400);
  assert.strictEqual((await ruim({ periodo_inicio: '2025-02-30' })).status, 400);
  const fim = await ruim({ periodo_inicio: '2025-06-01', periodo_fim: '2025-05-31' });
  assert.strictEqual(fim.status, 400);
  assert.match(fim.corpo.erro, /fim do período/i);
  assert.strictEqual((await ruim({ orgao_id: 99999 })).status, 400);
  assert.strictEqual((await ruim({ responsavel_id: 99999 })).status, 400);
  assert.strictEqual((await ruim({ orgao_id: 'abc' })).status, 400);
  const semCampos = await h.req('POST', '/auditorias', { token: ana.token, body: { titulo: 'só título' } });
  assert.strictEqual(semCampos.status, 400);
  assert.strictEqual((await ruim({ periodo_inicio: '2025-05-01', periodo_fim: '2025-05-01' })).status, 201); // um dia só vale
});

test('listar: filtros por órgão, responsável, status e busca sem acento; paginação', async () => {
  const marca = await criar(ana.token, { titulo: 'Fiscalização de Licitações', orgao_id: outroOrgao.id });
  const porOrgao = await h.req('GET', `/auditorias?orgao_id=${outroOrgao.id}`, { token: ana.token });
  assert.ok(porOrgao.corpo.dados.every((x) => x.orgao_id === outroOrgao.id));
  assert.ok(porOrgao.corpo.dados.some((x) => x.id === marca.id));
  const semAcento = await h.req('GET', '/auditorias?q=licitacoes', { token: ana.token });
  assert.ok(semAcento.corpo.dados.some((x) => x.id === marca.id));
  const executando = await h.req('GET', '/auditorias?status=Em%20execu%C3%A7%C3%A3o', { token: ana.token });
  assert.ok(executando.corpo.dados.every((x) => x.status === 'Em execução'));
  assert.strictEqual((await h.req('GET', '/auditorias?status=Inexistente', { token: ana.token })).status, 400);
  assert.strictEqual((await h.req('GET', '/auditorias?orgao_id=abc', { token: ana.token })).status, 400);
  const pag = await h.req('GET', '/auditorias?limite=2&pagina=1', { token: ana.token });
  assert.strictEqual(pag.corpo.dados.length, 2);
  assert.ok(pag.corpo.paginas >= 2);
});

test('responsáveis: lista usuários só com id, nome e área (sem e-mail)', async () => {
  const r = await h.req('GET', '/auditorias/responsaveis', { token: ana.token });
  assert.strictEqual(r.status, 200);
  assert.ok(r.corpo.dados.some((u) => u.nome === 'Ana Auditora'));
  assert.deepStrictEqual(Object.keys(r.corpo.dados[0]).sort(), ['area', 'id', 'nome']);
  assert.strictEqual((await h.req('GET', '/auditorias/responsaveis')).status, 401);
});

test('detalhe: 404 para id inexistente e 400 para id inválido', async () => {
  assert.strictEqual((await h.req('GET', '/auditorias/999999', { token: ana.token })).status, 404);
  assert.strictEqual((await h.req('GET', '/auditorias/abc', { token: ana.token })).status, 400);
});

test('editar: altera dados, incrementa a versão e grava a trilha; versão antiga → 409 com dados atuais', async () => {
  const a = await criar();
  const ok = await h.req('PUT', `/auditorias/${a.id}`, { token: ana.token, body: { ...corpo({ titulo: 'Título novo' }), versao: a.versao } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.corpo.auditoria.titulo, 'Título novo');
  assert.strictEqual(ok.corpo.auditoria.versao, 2);
  const velho = await h.req('PUT', `/auditorias/${a.id}`, { token: ana.token, body: { ...corpo({ titulo: 'Conflito' }), versao: 1 } });
  assert.strictEqual(velho.status, 409);
  assert.strictEqual(velho.corpo.versao_atual, 2);
  assert.strictEqual(velho.corpo.auditoria.titulo, 'Título novo');
  assert.strictEqual((await obter(a.id)).titulo, 'Título novo');
  const trilha = h.db.prepare("SELECT acao FROM auditoria WHERE entidade = 'auditoria' AND entidade_id = ? ORDER BY id").all(a.id).map((t) => t.acao);
  assert.deepStrictEqual(trilha, ['criar', 'editar']);
  assert.strictEqual((await h.req('PUT', '/auditorias/999999', { token: ana.token, body: corpo() })).status, 404);
});

test('máquina de estados: Planejada → Em execução → Concluída (com justificativa de "sem achados")', async () => {
  const a = await criar();
  const emExecucao = await mudar(a, 'Em execução');
  assert.strictEqual(emExecucao.status, 200);
  assert.strictEqual(emExecucao.corpo.auditoria.status, 'Em execução');
  assert.deepStrictEqual(emExecucao.corpo.auditoria.transicoes_permitidas, ['Concluída', 'Cancelada']);
  // sem achados e sem justificativa: não conclui
  const semJust = await mudar(emExecucao.corpo.auditoria, 'Concluída');
  assert.strictEqual(semJust.status, 409);
  assert.match(semJust.corpo.erro, /sem achados/i);
  const concluida = await mudar(emExecucao.corpo.auditoria, 'Concluída', { sem_achados_justificativa: 'Nenhuma irregularidade encontrada no período.' });
  assert.strictEqual(concluida.status, 200);
  assert.strictEqual(concluida.corpo.auditoria.status, 'Concluída');
  assert.deepStrictEqual(concluida.corpo.auditoria.transicoes_permitidas, []);
});

test('transições inválidas → 409 (pular etapa, voltar, estados finais)', async () => {
  const a = await criar();
  const pular = await mudar(a, 'Concluída');
  assert.strictEqual(pular.status, 409);
  assert.match(pular.corpo.erro, /Transição inválida/);
  const cancelada = await mudar(a, 'Cancelada', { motivo: 'Escopo substituído por outra auditoria' });
  assert.strictEqual(cancelada.status, 200);
  const deFinal = await mudar(cancelada.corpo.auditoria, 'Planejada', { motivo: 'Tentando voltar ao início' });
  assert.strictEqual(deFinal.status, 409);
  const emExec = await criar();
  const e = (await mudar(emExec, 'Em execução')).corpo.auditoria;
  assert.strictEqual((await mudar(e, 'Planejada')).status, 409);
  assert.strictEqual((await h.req('PUT', `/auditorias/${a.id}`, { token: ana.token, body: { ...corpo(), status: 'Qualquer' } })).status, 400);
});

test('cancelar exige justificativa de pelo menos 10 caracteres (400) e registra o motivo na trilha', async () => {
  const a = await criar();
  assert.strictEqual((await mudar(a, 'Cancelada')).status, 400);
  assert.strictEqual((await mudar(a, 'Cancelada', { motivo: 'curto' })).status, 400);
  const ok = await mudar(a, 'Cancelada', { motivo: 'Escopo substituído por outra auditoria' });
  assert.strictEqual(ok.status, 200);
  const trilha = h.db.prepare("SELECT motivo FROM auditoria WHERE entidade = 'auditoria' AND entidade_id = ? AND motivo IS NOT NULL").get(a.id);
  assert.strictEqual(trilha.motivo, 'Escopo substituído por outra auditoria');
});

test('estados finais congelam os dados; só o administrador reabre (com motivo), voltando para Em execução', async () => {
  const a = await criar();
  const c = (await mudar(a, 'Cancelada', { motivo: 'Cancelada para o teste de reabertura' })).corpo.auditoria;
  const edicao = await h.req('PUT', `/auditorias/${c.id}`, { token: ana.token, body: { ...corpo({ titulo: 'Mexendo' }), versao: c.versao, status: c.status } });
  assert.strictEqual(edicao.status, 409);
  const auditorTenta = await mudar(c, 'Em execução', { motivo: 'Quero reabrir a auditoria' });
  assert.strictEqual(auditorTenta.status, 403);
  const semMotivo = await mudar(c, 'Em execução', {}, admin.token);
  assert.strictEqual(semMotivo.status, 400);
  const reaberta = await mudar(c, 'Em execução', { motivo: 'Reaberta por decisão da chefia' }, admin.token);
  assert.strictEqual(reaberta.status, 200);
  assert.strictEqual(reaberta.corpo.auditoria.status, 'Em execução');
  // mesmo vale para uma auditoria concluída: o auditor nem vê a reabertura nas transições permitidas
  const d = await criar();
  const e = (await mudar(d, 'Em execução')).corpo.auditoria;
  const conc = (await mudar(e, 'Concluída', { sem_achados_justificativa: 'Sem irregularidades no período.' })).corpo.auditoria;
  assert.deepStrictEqual((await obter(conc.id, ana.token)).transicoes_permitidas, []);
  assert.deepStrictEqual((await obter(conc.id, admin.token)).transicoes_permitidas, ['Em execução']);
});

test('vincular achados: só do mesmo órgão; já vinculado a outra auditoria → 409; vínculo repetido é idempotente', async () => {
  const a = await criar();
  const b = await criar();
  const achado = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado vinculável' });
  const deOutro = await h.novoAchado(ana.token, outroOrgao.id, { titulo: 'Achado de outro órgão' });
  const ok = await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.corpo.auditoria.total_achados, 1);
  assert.strictEqual(ok.corpo.auditoria.achados[0].auditoria_titulo, a.titulo);
  assert.strictEqual((await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } })).status, 200);
  assert.strictEqual((await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: deOutro.id } })).status, 409);
  const outra = await h.req('POST', `/auditorias/${b.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  assert.strictEqual(outra.status, 409);
  assert.match(outra.corpo.erro, /outra auditoria/);
  assert.strictEqual((await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: 999999 } })).status, 404);
  assert.strictEqual((await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: {} })).status, 400);
  assert.strictEqual((await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_ids: [] } })).status, 400);
  const detalhe = await h.req('GET', `/achados/${achado.id}`, { token: ana.token });
  assert.strictEqual(detalhe.corpo.achado.auditoria_id, a.id);
});

test('vincular em lote é atômico: um achado inválido desfaz todos', async () => {
  const a = await criar();
  const bom = await h.novoAchado(ana.token, orgao.id);
  const ruim = await h.novoAchado(ana.token, outroOrgao.id);
  const r = await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_ids: [bom.id, ruim.id] } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual((await obter(a.id)).total_achados, 0);
});

test('desvincular: remove o vínculo (achado continua existindo); achado de outra auditoria → 404', async () => {
  const a = await criar();
  const achado = await h.novoAchado(ana.token, orgao.id);
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  const r = await h.req('DELETE', `/auditorias/${a.id}/achados/${achado.id}`, { token: ana.token });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.corpo.auditoria.total_achados, 0);
  assert.strictEqual((await h.req('GET', `/achados/${achado.id}`, { token: ana.token })).corpo.achado.auditoria_id, null);
  assert.strictEqual((await h.req('DELETE', `/auditorias/${a.id}/achados/${achado.id}`, { token: ana.token })).status, 404);
});

test('auditoria encerrada não recebe nem perde achados (vincular, desvincular, criar achado e mover pelo PUT)', async () => {
  const a = await criar();
  const achado = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado da auditoria encerrada' });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  const e = (await mudar(a, 'Em execução')).corpo.auditoria;
  const conc = (await mudar(e, 'Concluída')).corpo.auditoria;
  assert.strictEqual(conc.status, 'Concluída');
  const novo = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado novo demais' });
  assert.strictEqual((await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: novo.id } })).status, 409);
  assert.strictEqual((await h.req('DELETE', `/auditorias/${a.id}/achados/${achado.id}`, { token: ana.token })).status, 409);
  const criando = await h.req('POST', '/achados', {
    token: ana.token, body: { titulo: 'Achado criado já vinculado', descricao: 'Descrição suficiente', severidade: 'Baixo', orgao_id: orgao.id, auditoria_id: a.id },
  });
  assert.strictEqual(criando.status, 409);
  const mover = await h.req('PUT', `/achados/${achado.id}`, {
    token: ana.token, body: { titulo: achado.titulo, descricao: achado.descricao, severidade: achado.severidade, orgao_id: orgao.id, status: 'Em aberto', auditoria_id: null },
  });
  assert.strictEqual(mover.status, 409);
});

test('concluir: achado Crítico "Em aberto" sem plano de ação bloqueia; com plano (ou fora de "Em aberto") libera', async () => {
  const a = await criar();
  const critico = await h.novoAchado(ana.token, orgao.id, { titulo: 'Fraude em dispensa', severidade: 'Crítico' });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: critico.id } });
  const e = (await mudar(a, 'Em execução')).corpo.auditoria;
  const bloqueada = await mudar(e, 'Concluída');
  assert.strictEqual(bloqueada.status, 409);
  assert.match(bloqueada.corpo.erro, /Crítico/);
  assert.strictEqual((await plano(ana.token, critico.id)).status, 201);
  const liberada = await mudar((await obter(a.id)), 'Concluída');
  assert.strictEqual(liberada.status, 200);
  assert.strictEqual(liberada.corpo.auditoria.status, 'Concluída');
});

test('concluir com um Crítico que já saiu de "Em aberto" não é bloqueado', async () => {
  const a = await criar();
  const critico = await h.novoAchado(ana.token, orgao.id, { titulo: 'Crítico em análise', severidade: 'Crítico' });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: critico.id } });
  assert.strictEqual((await h.mudarStatus(ana.token, critico.id, 'Em análise')).status, 200);
  const e = (await mudar(a, 'Em execução')).corpo.auditoria;
  assert.strictEqual((await mudar(e, 'Concluída')).status, 200);
});

test('indicadores calculados em SQL: total, severidade, % resolvidos, atrasados, risco médio e planos vencidos', async () => {
  const a = await criar();
  const c1 = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado crítico do indicador', severidade: 'Crítico' });
  const a1 = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado alto do indicador', severidade: 'Alto' });
  const m1 = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado médio do indicador', severidade: 'Médio' });
  const b1 = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado baixo do indicador', severidade: 'Baixo' });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_ids: [c1.id, a1.id, m1.id, b1.id] } });
  assert.strictEqual((await h.mudarStatus(ana.token, b1.id, 'Em análise')).status, 200);
  assert.strictEqual((await h.mudarStatus(ana.token, b1.id, 'Implementado')).status, 200);
  h.db.prepare("UPDATE achados SET prazo_limite = '2020-01-01' WHERE id = ?").run(a1.id); // atrasado
  await plano(ana.token, c1.id);
  h.db.prepare("UPDATE planos_acao SET prazo = '2020-01-01' WHERE achado_id = ?").run(c1.id); // plano vencido
  const ind = (await obter(a.id)).indicadores;
  assert.strictEqual(ind.total_achados, 4);
  assert.deepStrictEqual(ind.por_severidade, { 'Crítico': 1, 'Alto': 1, 'Médio': 1, 'Baixo': 1 });
  assert.strictEqual(ind.implementados, 1);
  assert.strictEqual(ind.abertos, 3);
  assert.strictEqual(ind.percentual_resolvidos, 25);
  assert.strictEqual(ind.atrasados, 1);
  assert.strictEqual(ind.planos_vencidos, 1);
  assert.ok(ind.risco_medio > 0);
  // o resumo da lista traz o total e os abertos
  const linha = (await h.req('GET', '/auditorias?limite=100', { token: ana.token })).corpo.dados.find((x) => x.id === a.id);
  assert.strictEqual(linha.total_achados, 4);
  assert.strictEqual(linha.achados_abertos, 3);
});

test('achados: filtro por auditoria (id e "sem"), coluna Auditoria no CSV e vínculo na criação/edição', async () => {
  const a = await criar(ana.token, { titulo: 'Auditoria do filtro' });
  const criado = await h.req('POST', '/achados', {
    token: ana.token, body: { titulo: 'Já nasce vinculado', descricao: 'Descrição suficiente', severidade: 'Médio', orgao_id: orgao.id, auditoria_id: a.id },
  });
  assert.strictEqual(criado.status, 201);
  const solto = await h.novoAchado(ana.token, orgao.id, { titulo: 'Sem auditoria alguma' });
  const filtrado = await h.req('GET', `/achados?auditoria_id=${a.id}&limite=100`, { token: ana.token });
  assert.deepStrictEqual(filtrado.corpo.dados.map((x) => x.id), [criado.corpo.achado.id]);
  const sem = await h.req('GET', '/achados?auditoria_id=sem&limite=100', { token: ana.token });
  assert.ok(sem.corpo.dados.some((x) => x.id === solto.id));
  assert.ok(sem.corpo.dados.every((x) => x.auditoria_id === null));
  assert.strictEqual((await h.req('GET', '/achados?auditoria_id=abc', { token: ana.token })).status, 400);
  const csv = await h.req('GET', `/achados/exportar.csv?auditoria_id=${a.id}`, { token: ana.token });
  assert.match(csv.texto, /Auditoria do filtro\r\n$/);
  // vincular pelo PUT e desvincular com null
  const put = (auditoria_id) => h.req('PUT', `/achados/${solto.id}`, {
    token: ana.token, body: { titulo: solto.titulo, descricao: solto.descricao, severidade: solto.severidade, orgao_id: orgao.id, status: 'Em aberto', auditoria_id },
  });
  assert.strictEqual((await put(a.id)).corpo.achado.auditoria_id, a.id);
  assert.strictEqual((await put(null)).corpo.achado.auditoria_id, null);
  assert.strictEqual((await put(999999)).status, 400);
  const deOutroOrgao = await h.req('POST', '/achados', {
    token: ana.token, body: { titulo: 'Órgão errado', descricao: 'Descrição suficiente', severidade: 'Baixo', orgao_id: outroOrgao.id, auditoria_id: a.id },
  });
  assert.strictEqual(deOutroOrgao.status, 409);
});

test('trocar o órgão de um achado vinculado é barrado; desvincular antes permite', async () => {
  const a = await criar();
  const achado = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado preso à auditoria' });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  const mudarOrgao = (auditoria_id) => h.req('PUT', `/achados/${achado.id}`, {
    token: ana.token, body: { titulo: achado.titulo, descricao: achado.descricao, severidade: achado.severidade, orgao_id: outroOrgao.id, status: 'Em aberto', auditoria_id },
  });
  assert.strictEqual((await mudarOrgao(undefined)).status, 409);
  assert.strictEqual((await mudarOrgao(null)).status, 200);
});

test('trocar o órgão da auditoria com achados vinculados → 409; sem achados → permitido', async () => {
  const a = await criar();
  const livre = await h.req('PUT', `/auditorias/${a.id}`, { token: ana.token, body: { ...corpo({ orgao_id: outroOrgao.id }), versao: a.versao } });
  assert.strictEqual(livre.status, 200);
  const achado = await h.novoAchado(ana.token, outroOrgao.id);
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  const preso = await h.req('PUT', `/auditorias/${a.id}`, { token: ana.token, body: { ...corpo({ orgao_id: orgao.id }), versao: livre.corpo.auditoria.versao } });
  assert.strictEqual(preso.status, 409);
});

test('desfazer um achado não leva o achado vinculado para órgão diferente do da auditoria', async () => {
  const a = await criar();
  const achado = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado com histórico' });
  // edita o órgão antes de vincular (gera versão anterior com o órgão antigo)
  const mover = await h.req('PUT', `/achados/${achado.id}`, {
    token: ana.token, body: { titulo: achado.titulo, descricao: achado.descricao, severidade: achado.severidade, orgao_id: outroOrgao.id, status: 'Em aberto' },
  });
  assert.strictEqual(mover.status, 200);
  await h.req('PUT', `/auditorias/${a.id}`, { token: ana.token, body: { ...corpo({ orgao_id: outroOrgao.id }), versao: a.versao } });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  const desfazer = await h.req('POST', `/achados/${achado.id}/desfazer`, { token: ana.token });
  assert.strictEqual(desfazer.status, 409);
  assert.match(desfazer.corpo.erro, /órgão/);
  assert.strictEqual((await h.req('GET', `/achados/${achado.id}`, { token: ana.token })).corpo.achado.orgao_id, outroOrgao.id);
});

test('excluir: só admin (auditor recebe 403); exclusão lógica que DESVINCULA os achados sem excluí-los', async () => {
  const a = await criar();
  const achado = await h.novoAchado(ana.token, orgao.id, { titulo: 'Sobrevive à exclusão' });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  assert.strictEqual((await h.req('DELETE', `/auditorias/${a.id}`, { token: ana.token })).status, 403);
  assert.strictEqual((await obter(a.id)).total_achados, 1);
  const r = await h.req('DELETE', `/auditorias/${a.id}`, { token: admin.token });
  assert.strictEqual(r.status, 200);
  assert.match(r.corpo.mensagem, /desvinculados/);
  assert.strictEqual((await h.req('GET', `/auditorias/${a.id}`, { token: admin.token })).status, 404);
  assert.strictEqual((await h.req('DELETE', `/auditorias/${a.id}`, { token: admin.token })).status, 404);
  const vivo = (await h.req('GET', `/achados/${achado.id}`, { token: ana.token })).corpo.achado;
  assert.strictEqual(vivo.auditoria_id, null);
  const linha = h.db.prepare('SELECT excluido FROM auditorias WHERE id = ?').get(a.id);
  assert.strictEqual(linha.excluido, 1); // o registro foi preservado
  const trilha = h.db.prepare("SELECT acao FROM auditoria WHERE entidade = 'auditoria' AND entidade_id = ? ORDER BY id").all(a.id).map((t) => t.acao);
  assert.ok(trilha.includes('excluir'));
});

test('linha do tempo e trilha registram criação, vínculo e desvínculo da auditoria', async () => {
  const a = await criar();
  const achado = await h.novoAchado(ana.token, orgao.id);
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  await h.req('DELETE', `/auditorias/${a.id}/achados/${achado.id}`, { token: ana.token });
  const d = await obter(a.id);
  assert.ok(d.linha_do_tempo.length >= 3);
  const doAchado = h.db.prepare("SELECT depois FROM auditoria WHERE entidade = 'achado' AND entidade_id = ? AND depois LIKE '%auditoria_id%' ORDER BY id").all(achado.id);
  assert.strictEqual(doAchado.length, 2);
});

test('órgão com auditoria ativa não pode ser excluído (409); só com auditorias excluídas, é removido logicamente', async () => {
  const o = await h.novoOrgao(admin.token, 'Órgão com auditoria');
  const a = await criar(ana.token, { orgao_id: o.id });
  const bloqueado = await h.req('DELETE', `/orgaos/${o.id}`, { token: admin.token });
  assert.strictEqual(bloqueado.status, 409);
  assert.match(bloqueado.corpo.erro, /auditoria/);
  await h.req('DELETE', `/auditorias/${a.id}`, { token: admin.token });
  const ok = await h.req('DELETE', `/orgaos/${o.id}`, { token: admin.token });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(h.db.prepare('SELECT COUNT(*) AS n FROM auditorias WHERE orgao_id = ?').get(o.id).n, 1);
});

test('relatório e CSV da auditoria: dados + indicadores; CSV com BOM, cabeçalho e neutralização de fórmulas', async () => {
  const a = await criar(ana.token, { titulo: '=SOMA(A1)' });
  const achado = await h.novoAchado(ana.token, orgao.id, { titulo: 'Achado do relatório', severidade: 'Alto' });
  await h.req('POST', `/auditorias/${a.id}/achados`, { token: ana.token, body: { achado_id: achado.id } });
  const rel = await h.req('GET', `/auditorias/${a.id}/relatorio`, { token: ana.token });
  assert.strictEqual(rel.status, 200);
  assert.ok(rel.corpo.gerado_em);
  assert.strictEqual(rel.corpo.auditoria.indicadores.total_achados, 1);
  assert.strictEqual(rel.corpo.auditoria.achados[0].titulo, 'Achado do relatório');
  const csv = await h.req('GET', `/auditorias/${a.id}/exportar.csv`, { token: ana.token });
  assert.strictEqual(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.ok(csv.texto.startsWith('﻿Auditoria;ID;Título;Severidade;Status;Órgão'));
  assert.match(csv.texto, /\r\n'=SOMA\(A1\);/);
  assert.match(csv.texto, /Achado do relatório/);
  assert.strictEqual((await h.req('GET', '/auditorias/999999/relatorio', { token: ana.token })).status, 404);
  assert.strictEqual((await h.req('GET', '/auditorias/999999/exportar.csv', { token: ana.token })).status, 404);
});
