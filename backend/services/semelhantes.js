const db = require('../db');
const ia = require('./ia');
const { cosseno, textoDoAchado } = require('./vetores');

function limiarSemelhante() {
  const n = Number(String(process.env.SEMELHANTES_LIMIAR || '').replace(',', '.'));
  return n > 0 && n <= 1 ? n : 0.80;
}
function limiarDuplicidade() {
  const n = Number(String(process.env.SEMELHANTES_LIMIAR_DUPLICIDADE || '').replace(',', '.'));
  return n > 0 && n <= 1 ? n : 0.9;
}



function guardarEmbedding(achadoId, vetor, modelo) {
  db.prepare(
    `INSERT INTO achados_embedding (achado_id, vetor, modelo, atualizado_em) VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(achado_id) DO UPDATE SET vetor = excluded.vetor, modelo = excluded.modelo, atualizado_em = excluded.atualizado_em`
  ).run(achadoId, JSON.stringify(vetor), modelo);
}

async function atualizarEmbedding(achadoId) {
  const achado = db.prepare('SELECT titulo, descricao FROM achados WHERE id = ? AND excluido_em IS NULL').get(achadoId);
  if (!achado) return false;
  const texto = textoDoAchado(achado.titulo, achado.descricao);
  const { vetor, modelo } = await ia.embedding(texto);
  // Se o achado foi excluído ou editado durante a chamada ao modelo, o vetor está obsoleto e não é gravado.
  const atual = db.prepare('SELECT titulo, descricao FROM achados WHERE id = ? AND excluido_em IS NULL').get(achadoId);
  if (!atual || textoDoAchado(atual.titulo, atual.descricao) !== texto) return false;
  guardarEmbedding(achadoId, vetor, modelo);
  return true;
}

// Não espera o resultado: a IA fora do ar não pode atrapalhar a criação ou a edição.
function atualizarEmbeddingEmSegundoPlano(achadoId) {
  return atualizarEmbedding(achadoId).catch((erro) => {
    if (!(erro instanceof ia.ErroIA)) console.error('Erro ao gerar embedding:', erro);
    return false;
  });
}

function removerEmbedding(achadoId) {
  db.prepare('DELETE FROM achados_embedding WHERE achado_id = ?').run(achadoId);
}

async function buscarSemelhantes(titulo, descricao, opcoes = {}) {
  const limiar = limiarSemelhante();
  const { vetor } = await ia.embedding(textoDoAchado(titulo, descricao));
  const linhas = db.prepare(
    `SELECT a.id, a.titulo, a.orgao_id, a.orgao_nome, a.severidade, e.vetor
     FROM achados_embedding e JOIN vw_achados_detalhados a ON a.id = e.achado_id`
  ).all();

  const ranking = linhas
    .filter((l) => !opcoes.excluirId || l.id !== Number(opcoes.excluirId))
    .map((l) => ({ l, similaridade: cosseno(vetor, JSON.parse(l.vetor)) }))
    .filter((x) => x.similaridade >= limiar)
    .sort((x, y) => y.similaridade - x.similaridade)
    .slice(0, 3)
    .map(({ l, similaridade }) => ({
      id: l.id,
      titulo: l.titulo,
      orgao_nome: l.orgao_nome,
      severidade: l.severidade,
      mesmo_orgao: opcoes.orgaoId ? l.orgao_id === Number(opcoes.orgaoId) : false,
      similaridade: Number(similaridade.toFixed(4)),
      percentual: Math.round(similaridade * 100),
    }));

  return {
    semelhantes: ranking,
    limiar,
    limiar_duplicidade: limiarDuplicidade(),
    possivel_duplicidade: ranking.length > 0 && ranking[0].similaridade >= limiarDuplicidade(),
    total_indexados: linhas.length,
  };
}

// Base do kNN: achados ativos que já têm embedding.
function corpusClassificado() {
  return db.prepare(
    `SELECT a.id, a.titulo, a.descricao, a.severidade, a.orgao_id, e.vetor
     FROM achados_embedding e JOIN achados a ON a.id = e.achado_id WHERE a.excluido_em IS NULL`
  ).all().map((l) => ({ ...l, vetor: JSON.parse(l.vetor) }));
}

async function reindexar({ todos = false } = {}) {
  const achados = db.prepare(
    `SELECT a.id FROM achados a
     ${todos ? '' : 'LEFT JOIN achados_embedding e ON e.achado_id = a.id'}
     WHERE a.excluido_em IS NULL ${todos ? '' : 'AND e.achado_id IS NULL'} ORDER BY a.id`
  ).all();
  let gerados = 0;
  let erro = null;
  for (const { id } of achados) {
    try {
      await atualizarEmbedding(id);
      gerados += 1;
    } catch (e) {
      erro = e instanceof ia.ErroIA ? e.message : String(e.message || e);
      break; // Se a IA está fora do ar, não adianta tentar os demais.
    }
  }
  return { total: achados.length, gerados, falhas: achados.length - gerados, erro };
}

module.exports = {
  cosseno, textoDoAchado, atualizarEmbedding, atualizarEmbeddingEmSegundoPlano, removerEmbedding,
  buscarSemelhantes, reindexar, corpusClassificado, limiarSemelhante, limiarDuplicidade,
};
