// Auditoria final (B1 e B7): o desfazer não pode devolver o achado a um órgão removido (lógica ou fisicamente).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');

let token;
before(async () => { await h.iniciar(); ({ token } = await h.novoUsuario('Admin Desfazer')); });
after(() => h.encerrar());

// Cria um achado no órgão `de` e o move para o órgão `para` (gera o snapshot que o desfazer usaria)
async function achadoMovido(de, para, extra = {}) {
  const a = await h.novoAchado(token, de.id, extra);
  const r = await h.req('PUT', `/achados/${a.id}`, { token, body: {
    titulo: a.titulo, descricao: a.descricao, severidade: a.severidade, orgao_id: para.id, status: a.status, versao: a.versao,
  } });
  assert.strictEqual(r.status, 200, r.texto);
  return a;
}
const historico = (id) => h.db.prepare('SELECT COUNT(*) n FROM achados_historico WHERE achado_id = ?').get(id).n;

test('caminho feliz: desfazer a mudança de órgão devolve o achado ao órgão anterior', async () => {
  const [a1, b1] = [await h.novoOrgao(token, 'Feliz A'), await h.novoOrgao(token, 'Feliz B')];
  const a = await achadoMovido(a1, b1);
  const r = await h.req('POST', `/achados/${a.id}/desfazer`, { token });
  assert.strictEqual(r.status, 200, r.texto);
  assert.strictEqual(r.corpo.achado.orgao_id, a1.id);
});

test('exclusão LÓGICA do órgão anterior: desfazer responde 409 claro e não restaura o achado', async () => {
  const [a1, b1] = [await h.novoOrgao(token, 'Lógica A'), await h.novoOrgao(token, 'Lógica B')];
  // A só pode ser removido logicamente se tiver achado já excluído
  const antigo = await h.novoAchado(token, a1.id, { titulo: 'Achado antigo excluído' });
  assert.strictEqual((await h.req('DELETE', `/achados/${antigo.id}`, { token })).status, 200);
  const a = await achadoMovido(a1, b1);
  const del = await h.req('DELETE', `/orgaos/${a1.id}`, { token });
  assert.strictEqual(del.status, 200, del.texto);
  assert.ok(h.db.prepare('SELECT excluido_em FROM orgaos WHERE id = ?').get(a1.id).excluido_em, 'foi exclusão lógica');

  const antes = historico(a.id);
  const r = await h.req('POST', `/achados/${a.id}/desfazer`, { token });
  assert.strictEqual(r.status, 409, r.texto);
  assert.match(r.corpo.erro, /órgão/i);
  assert.match(r.corpo.erro, /removido/i);
  assert.strictEqual(h.db.prepare('SELECT orgao_id FROM achados WHERE id = ?').get(a.id).orgao_id, b1.id, 'achado continua no órgão atual');
  assert.strictEqual(historico(a.id), antes, 'o snapshot não é consumido pela tentativa recusada');
  // o índice de conformidade e as listas continuam coerentes: o achado só conta para B
  const rank = (await h.req('GET', '/orgaos/ranking', { token })).corpo.ranking;
  assert.ok(!rank.some((o) => o.id === a1.id), 'órgão removido fora do ranking');
  assert.strictEqual(rank.find((o) => o.id === b1.id).total_achados, 1);
  const lista = (await h.req('GET', `/achados?orgao_id=${b1.id}`, { token })).corpo;
  assert.strictEqual(lista.total, 1);
});

test('exclusão FÍSICA do órgão anterior: desfazer responde 409 claro (não 500) e nada muda', async () => {
  const [a1, b1] = [await h.novoOrgao(token, 'Física A'), await h.novoOrgao(token, 'Física B')];
  const a = await achadoMovido(a1, b1); // A fica sem nenhum achado => exclusão física
  const del = await h.req('DELETE', `/orgaos/${a1.id}`, { token });
  assert.strictEqual(del.status, 200, del.texto);
  assert.strictEqual(h.db.prepare('SELECT COUNT(*) n FROM orgaos WHERE id = ?').get(a1.id).n, 0, 'foi exclusão física');

  const antes = historico(a.id);
  const r = await h.req('POST', `/achados/${a.id}/desfazer`, { token });
  assert.strictEqual(r.status, 409, r.texto);
  assert.match(r.corpo.erro, /órgão/i);
  assert.strictEqual(h.db.prepare('SELECT orgao_id FROM achados WHERE id = ?').get(a.id).orgao_id, b1.id);
  assert.strictEqual(historico(a.id), antes);
  assert.strictEqual(h.db.prepare('PRAGMA foreign_key_check').all().length, 0);
});

test('depois da recusa, editar manualmente (outro órgão) e desfazer de novo segue funcionando', async () => {
  const [a1, b1, c1] = [await h.novoOrgao(token, 'Manual A'), await h.novoOrgao(token, 'Manual B'), await h.novoOrgao(token, 'Manual C')];
  const a = await achadoMovido(a1, b1);
  await h.req('DELETE', `/orgaos/${a1.id}`, { token });
  assert.strictEqual((await h.req('POST', `/achados/${a.id}/desfazer`, { token })).status, 409);
  const atual = (await h.req('GET', `/achados/${a.id}`, { token })).corpo.achado;
  const put = await h.req('PUT', `/achados/${a.id}`, { token, body: {
    titulo: atual.titulo, descricao: atual.descricao, severidade: atual.severidade, orgao_id: c1.id, status: atual.status, versao: atual.versao,
  } });
  assert.strictEqual(put.status, 200, put.texto);
  const r = await h.req('POST', `/achados/${a.id}/desfazer`, { token });
  assert.strictEqual(r.status, 200, r.texto); // o último snapshot (B) ainda existe
  assert.strictEqual(r.corpo.achado.orgao_id, b1.id);
});
