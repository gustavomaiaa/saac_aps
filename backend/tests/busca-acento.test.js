// Auditoria final (B4): a busca por texto ignora acento, cedilha, til e maiúsculas/minúsculas.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const { normalizarBusca } = require('../services/texto');

let token; let orgao;
const TITULOS = {
  licitacao: 'Licitação sem documentação adequada',
  saude: 'Falta de medicamentos na unidade de SAÚDE',
  acao: 'AÇÃO de fiscalização não realizada',
  pct: 'Desconto de 100% no contrato',
  sublinhado: 'Código_interno duplicado',
};
before(async () => {
  await h.iniciar();
  ({ token } = await h.novoUsuario());
  orgao = await h.novoOrgao(token, 'Órgão da busca');
  for (const t of Object.values(TITULOS)) await h.novoAchado(token, orgao.id, { titulo: t, descricao: 'Descrição genérica do achado' });
  await h.novoAchado(token, orgao.id, { titulo: 'Achado comum', descricao: 'A DESCRIÇÃO menciona a Informação do fornecedor' });
});
after(() => h.encerrar());

const buscar = async (q, extra = '') => (await h.req('GET', `/achados?q=${encodeURIComponent(q)}${extra}`, { token })).corpo;
const titulos = (corpo) => corpo.dados.map((a) => a.titulo);

test('normalizarBusca remove acento, cedilha e til e converte para minúsculas', () => {
  assert.strictEqual(normalizarBusca('LICITAÇÃO Não Há Ação'), 'licitacao nao ha acao');
  assert.strictEqual(normalizarBusca('SAÚDE'), 'saude');
  assert.strictEqual(normalizarBusca(null), '');
});

test('"licitacao" acha "Licitação" e "LICITAÇÃO" acha o mesmo registro', async () => {
  for (const q of ['licitacao', 'LICITAÇÃO', 'Licitação', 'licitaçao', 'LiCiTaCaO']) {
    assert.deepStrictEqual(titulos(await buscar(q)), [TITULOS.licitacao], `q=${q}`);
  }
});

test('"SAUDE" acha "SAÚDE" e "saúde" acha o mesmo título; acento no termo e no dado são equivalentes', async () => {
  for (const q of ['SAUDE', 'saúde', 'Saude', 'SAÚDE']) assert.deepStrictEqual(titulos(await buscar(q)), [TITULOS.saude], `q=${q}`);
});

test('cedilha e til: "acao" acha "AÇÃO" e "nao" acha "não"', async () => {
  assert.deepStrictEqual(titulos(await buscar('acao de')), [TITULOS.acao]);
  assert.deepStrictEqual(titulos(await buscar('AÇÃO DE')), [TITULOS.acao]);
  // 'acao' também está dentro de 'Licitação' (e de 'documentação'): a busca por parte da palavra segue valendo
  assert.strictEqual((await buscar('acao')).total, 3);
  assert.deepStrictEqual(titulos(await buscar('nao realizada')), [TITULOS.acao]);
});

test('a busca também olha a descrição', async () => {
  assert.deepStrictEqual(titulos(await buscar('descricao menciona')), ['Achado comum']);
  assert.deepStrictEqual(titulos(await buscar('INFORMAÇÃO')), ['Achado comum']);
});

test('não cria falsos positivos: palavras diferentes continuam sem casar', async () => {
  assert.strictEqual((await buscar('licitacoes')).total, 0);
  assert.strictEqual((await buscar('xyz-inexistente')).total, 0);
});

test('% e _ continuam sendo buscados literalmente', async () => {
  assert.deepStrictEqual(titulos(await buscar('100%')), [TITULOS.pct]);
  assert.strictEqual((await buscar('%')).total, 1);
  assert.deepStrictEqual(titulos(await buscar('digo_int')), [TITULOS.sublinhado]);
  assert.strictEqual((await buscar('_')).total, 1);
});

test('filtros, paginação e CSV continuam coerentes com a busca sem acento', async () => {
  // combinação com outros filtros
  assert.strictEqual((await buscar('saude', '&severidade=Alto')).total, 1);
  assert.strictEqual((await buscar('saude', '&severidade=Crítico')).total, 0);
  assert.strictEqual((await buscar('saude', `&orgao_id=${orgao.id}`)).total, 1);
  // paginação: 'a' casa com todos (6 achados); limite=2 → 3 páginas
  const p1 = await buscar('a', '&limite=2&pagina=1');
  assert.strictEqual(p1.total, 6);
  assert.strictEqual(p1.paginas, 3);
  assert.strictEqual(p1.dados.length, 2);
  const p3 = await buscar('a', '&limite=2&pagina=3');
  assert.strictEqual(p3.dados.length, 2);
  // sem q a listagem é a mesma de antes
  assert.strictEqual((await h.req('GET', '/achados', { token })).corpo.total, 6);
  // CSV com o mesmo filtro tem as mesmas linhas da listagem
  const csv = await h.req('GET', `/achados/exportar.csv?q=${encodeURIComponent('LICITACAO')}`, { token });
  assert.strictEqual(csv.status, 200);
  assert.match(csv.texto, /Licitação sem documentação adequada/);
  assert.doesNotMatch(csv.texto, /SAÚDE/);
  const csvTodos = await h.req('GET', '/achados/exportar.csv', { token });
  assert.strictEqual(csvTodos.texto.trim().split('\n').length >= 7, true);
});
