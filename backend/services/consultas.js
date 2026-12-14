// services/consultas.js — consultas SQL das regras: achados com risco/prazo/progresso, índice dos órgãos e
// indicadores do dashboard. A "data atual" sempre vem de services/relogio.js (injetável).
const db = require('../db');
const relogio = require('./relogio');
const regras = require('./regras');
const { mesFortalezaSql } = require('./tempo');

const ABERTOS_SQL = regras.STATUS_ABERTOS.map((s) => `'${s}'`).join(', ');
const casePeso = (coluna) => `CASE ${coluna} ${Object.entries(regras.CONFIG.pesoSeveridade)
  .map(([severidade, peso]) => `WHEN '${severidade}' THEN ${peso}`).join(' ')} ELSE 0 END`;

// Achados detalhados + pontuação de risco (só dos abertos) + contagem de planos
const SQL_ACHADOS = `
  SELECT base.*,
    CASE WHEN base.status IN (${ABERTOS_SQL}) THEN
      ROUND(${casePeso('base.severidade')} * MIN(${regras.CONFIG.risco.tetoMultiplicador.toFixed(2)},
        1 + ${regras.CONFIG.risco.incrementoPorAberto} * base.outros_abertos), 2)
    END AS risco
  FROM (
    SELECT v.*,
      (SELECT COUNT(*) FROM achados b WHERE b.orgao_id = v.orgao_id AND b.id <> v.id AND b.excluido_em IS NULL
         AND b.status IN (${ABERTOS_SQL})) AS outros_abertos,
      (SELECT COUNT(*) FROM planos_acao p WHERE p.achado_id = v.id AND p.excluido = 0) AS planos_total,
      (SELECT COUNT(*) FROM planos_acao p WHERE p.achado_id = v.id AND p.excluido = 0 AND p.status = 'Concluído') AS planos_concluidos
    FROM vw_achados_detalhados v
  ) AS base`;

// Acrescenta o indicador de prazo, o progresso e a sugestão de encerramento
function completar(achado) {
  const { planos_total: total, planos_concluidos: concluidos } = achado;
  return {
    ...achado,
    ...regras.situacaoPrazo(achado.prazo_limite, achado.status),
    progresso: regras.progresso(total, concluidos),
    sugerir_implementado: regras.sugerirImplementado(achado.status, total, concluidos),
  };
}

const ORDENS = {
  recentes: 'criado_em DESC, id DESC',
  risco: 'risco IS NULL, risco DESC, prazo_limite ASC, id DESC',
};

function listarAchados(whereSql, parametros, { ordem = 'recentes', limite, offset } = {}) {
  const paginacao = limite === undefined ? '' : ' LIMIT ? OFFSET ?';
  const extras = limite === undefined ? [] : [limite, offset];
  return db.prepare(`SELECT * FROM (${SQL_ACHADOS}) ${whereSql} ORDER BY ${ORDENS[ordem]}${paginacao}`)
    .all(...parametros, ...extras).map(completar);
}

function buscarAchado(id) {
  const linha = db.prepare(`SELECT * FROM (${SQL_ACHADOS}) WHERE id = ?`).get(id);
  return linha ? completar(linha) : null;
}

// Condição SQL do filtro "Atrasados" (a data vai como parâmetro)
const filtroAtrasados = () => ({ sql: `(status IN (${ABERTOS_SQL}) AND prazo_limite < ?)`, parametro: relogio.hoje() });

const planosPendentes = (achadoId) => db.prepare(
  "SELECT COUNT(*) AS n FROM planos_acao WHERE achado_id = ? AND excluido = 0 AND status <> 'Concluído'"
).get(achadoId).n;

// ---------- Órgãos ----------
function indicesOrgaos(orgaoId) {
  const filtro = orgaoId === undefined ? '' : 'AND o.id = ?';
  const parametros = orgaoId === undefined ? [relogio.hoje()] : [relogio.hoje(), orgaoId];
  const linhas = db.prepare(
    `SELECT o.id, o.nome, o.tipo,
       COUNT(a.id) AS total_achados,
       COALESCE(SUM(a.status IN (${ABERTOS_SQL})), 0) AS abertos,
       COALESCE(SUM(CASE WHEN a.status IN (${ABERTOS_SQL}) THEN ${casePeso('a.severidade')} ELSE 0 END), 0) AS peso_abertos,
       COALESCE(SUM(a.status IN (${ABERTOS_SQL}) AND a.prazo_limite < ?), 0) AS atrasados,
       COALESCE(SUM(a.status <> 'Rejeitado'), 0) AS achados_validos,
       COALESCE(SUM(a.status = 'Implementado'), 0) AS resolvidos
     FROM orgaos o LEFT JOIN achados a ON a.orgao_id = o.id AND a.excluido_em IS NULL
     WHERE o.excluido_em IS NULL ${filtro}
     GROUP BY o.id`
  ).all(...parametros);
  return linhas.map((l) => ({
    ...l,
    ...regras.indiceConformidade({
      pesoAbertos: l.peso_abertos, atrasados: l.atrasados, achadosValidos: l.achados_validos, resolvidos: l.resolvidos,
    }),
  }));
}

// 1º lugar = maior índice de conformidade
const rankingOrgaos = () => indicesOrgaos()
  .sort((a, b) => b.indice - a.indice || a.nome.localeCompare(b.nome, 'pt-BR'))
  .map((o, i) => ({ posicao: i + 1, ...o }));

// Linha do tempo do órgão: o que foi feito nele, nos achados dele e nos planos desses achados
function linhaDoTempo(orgaoId, limite = 30) {
  const linhas = db.prepare(
    `SELECT au.id, au.acao, au.entidade, au.entidade_id, au.criado_em, au.motivo, au.antes, au.depois, u.nome AS usuario_nome,
            COALESCE(a.titulo, o.nome) AS titulo
     FROM auditoria au
     JOIN usuarios u ON u.id = au.usuario_id
     LEFT JOIN planos_acao p ON au.entidade = 'plano' AND p.id = au.entidade_id
     LEFT JOIN achados a ON a.id = CASE au.entidade WHEN 'achado' THEN au.entidade_id WHEN 'plano' THEN p.achado_id END
     LEFT JOIN orgaos o ON au.entidade = 'orgao' AND o.id = au.entidade_id
     WHERE a.orgao_id = ? OR o.id = ?
     ORDER BY au.criado_em DESC, au.id DESC LIMIT ?`
  ).all(orgaoId, orgaoId, limite);
  const status = (json) => { try { return JSON.parse(json).status || null; } catch (e) { return null; } };
  return linhas.map(({ antes, depois, ...l }) => {
    const [de, para] = [status(antes), status(depois)];
    const mudou = l.entidade === 'achado' && de !== null && para !== null && de !== para; // criação e exclusão não são mudança de status
    return { ...l, status_antes: mudou ? de : null, status_depois: mudou ? para : null };
  });
}

// ---------- Dashboard ----------
function indicadoresDashboard() {
  const hoje = relogio.hoje();
  const um = (sql, ...p) => db.prepare(sql).get(...p);
  const totais = um(
    `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'Implementado'), 0) AS resolvidos,
            COALESCE(SUM(status = 'Rejeitado'), 0) AS rejeitados
     FROM vw_achados_detalhados`
  );
  const filtro = filtroAtrasados();
  const validos = totais.total - totais.rejeitados;
  return {
    atrasados: um(`SELECT COUNT(*) AS n FROM vw_achados_detalhados WHERE ${filtro.sql}`, filtro.parametro).n,
    taxa_resolucao: validos ? Math.round((totais.resolvidos / validos) * 100) : null,
    tempo_medio_resolucao_dias: um(
      `SELECT ROUND(AVG(julianday(date(resolvido_em, '-3 hours')) - julianday(date(criado_em, '-3 hours'))), 1) AS dias
       FROM vw_achados_detalhados WHERE status = 'Implementado' AND resolvido_em IS NOT NULL`
    ).dias,
    planos_vencidos: um(
      `SELECT COUNT(*) AS n FROM planos_acao p JOIN achados a ON a.id = p.achado_id
       WHERE p.excluido = 0 AND a.excluido_em IS NULL AND p.status <> 'Concluído' AND p.prazo < ?`, hoje
    ).n,
    // abertos = achados criados no mês; resolvidos = marcados como Implementado no mês (horário de Fortaleza)
    por_mes: db.prepare(
      `SELECT mes, SUM(abertos) AS abertos, SUM(resolvidos) AS resolvidos FROM (
         SELECT ${mesFortalezaSql('criado_em')} AS mes, 1 AS abertos, 0 AS resolvidos FROM vw_achados_detalhados
         UNION ALL
         SELECT ${mesFortalezaSql('resolvido_em')}, 0, 1 FROM vw_achados_detalhados
         WHERE status = 'Implementado' AND resolvido_em IS NOT NULL
       ) GROUP BY mes ORDER BY mes DESC LIMIT 12`
    ).all().reverse(),
  };
}

// ---------- Auditorias (Sprint VI) ----------
const FILTRO_VIVOS = 'excluido_em IS NULL';

// Indicadores de uma auditoria, todos calculados em SQL sobre os achados vinculados (sem excluídos)
function indicadoresAuditoria(auditoriaId) {
  const hoje = relogio.hoje();
  const l = db.prepare(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(severidade = 'Crítico'), 0) AS critico, COALESCE(SUM(severidade = 'Alto'), 0) AS alto,
       COALESCE(SUM(severidade = 'Médio'), 0) AS medio, COALESCE(SUM(severidade = 'Baixo'), 0) AS baixo,
       COALESCE(SUM(status IN (${ABERTOS_SQL})), 0) AS abertos,
       COALESCE(SUM(status = 'Implementado'), 0) AS implementados,
       COALESCE(SUM(status = 'Rejeitado'), 0) AS rejeitados,
       COALESCE(SUM(status IN (${ABERTOS_SQL}) AND prazo_limite < ?), 0) AS atrasados,
       AVG(risco) AS risco_medio
     FROM (${SQL_ACHADOS}) WHERE auditoria_id = ?`
  ).get(hoje, auditoriaId);
  const validos = l.total - l.rejeitados;
  const vencidos = db.prepare(
    `SELECT COUNT(*) AS n FROM planos_acao p JOIN achados a ON a.id = p.achado_id
     WHERE a.auditoria_id = ? AND a.${FILTRO_VIVOS} AND p.excluido = 0 AND p.status <> 'Concluído' AND p.prazo < ?`
  ).get(auditoriaId, hoje).n;
  return {
    total_achados: l.total,
    por_severidade: { 'Crítico': l.critico, 'Alto': l.alto, 'Médio': l.medio, 'Baixo': l.baixo },
    abertos: l.abertos, implementados: l.implementados, rejeitados: l.rejeitados,
    percentual_resolvidos: validos > 0 ? Math.round((l.implementados / validos) * 100) : null,
    atrasados: l.atrasados,
    risco_medio: l.risco_medio === null ? null : Math.round(l.risco_medio * 100) / 100,
    planos_vencidos: vencidos,
  };
}

// Achados Críticos "Em aberto" sem nenhum plano de ação (impedem concluir a auditoria)
const criticosSemPlano = (auditoriaId) => db.prepare(
  `SELECT COUNT(*) AS n FROM achados a
   WHERE a.auditoria_id = ? AND a.${FILTRO_VIVOS} AND a.severidade = 'Crítico' AND a.status = 'Em aberto'
     AND NOT EXISTS (SELECT 1 FROM planos_acao p WHERE p.achado_id = a.id AND p.excluido = 0)`
).get(auditoriaId).n;

const totalAchadosAuditoria = (auditoriaId) => db.prepare(
  `SELECT COUNT(*) AS n FROM achados WHERE auditoria_id = ? AND ${FILTRO_VIVOS}`
).get(auditoriaId).n;

module.exports = {
  indicadoresAuditoria, criticosSemPlano, totalAchadosAuditoria,
  listarAchados, buscarAchado, filtroAtrasados, planosPendentes, indicesOrgaos, rankingOrgaos, linhaDoTempo,
  indicadoresDashboard,
};
