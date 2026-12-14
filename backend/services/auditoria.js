// services/auditoria.js — trilha de auditoria (quem fez o quê, quando, com o estado antes/depois)
const db = require('../db');

const CAMPOS = ['titulo', 'descricao', 'severidade', 'status', 'orgao_id', 'recomendacao'];

// Recorte do achado que é guardado em antes/depois
function estadoAchado(achado) {
  const estado = {};
  CAMPOS.forEach((c) => { estado[c] = achado[c] === undefined ? null : achado[c]; });
  return estado;
}

function registrar({ usuarioId, acao, entidade = 'achado', entidadeId, antes = null, depois = null, motivo = null }) {
  db.prepare(
    'INSERT INTO auditoria (usuario_id, acao, entidade, entidade_id, antes, depois, motivo) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(usuarioId, acao, entidade, entidadeId,
    antes === null ? null : JSON.stringify(antes), depois === null ? null : JSON.stringify(depois), motivo);
}

// Recortes guardados para planos de ação e órgãos
const recorte = (campos, origem) => Object.fromEntries(campos.map((c) => [c, origem[c] === undefined ? null : origem[c]]));
const estadoPlano = (plano) => recorte(['achado_id', 'descricao', 'responsavel', 'prazo', 'status'], plano);
const estadoOrgao = (orgao) => recorte(['nome', 'tipo'], orgao);
const estadoAuditoria = (a) => recorte(['orgao_id', 'titulo', 'escopo', 'periodo_inicio', 'periodo_fim', 'responsavel_id', 'status', 'sem_achados_justificativa'], a);

const lerJson = (texto) => { try { return texto ? JSON.parse(texto) : null; } catch (e) { return null; } };

// Registros mais recentes primeiro, com o nome de quem agiu e a lista de campos alterados.
// `where` é sempre um texto fixo deste módulo (os valores vão em parâmetros).
function consultar(where, parametros) {
  const linhas = db.prepare(
    `SELECT a.id, a.usuario_id, u.nome AS usuario_nome, a.acao, a.entidade, a.entidade_id, a.criado_em, a.antes, a.depois, a.motivo
     FROM auditoria a JOIN usuarios u ON u.id = a.usuario_id
     WHERE ${where}
     ORDER BY a.id DESC`
  ).all(...parametros);
  return linhas.map((l) => {
    const antes = lerJson(l.antes);
    const depois = lerJson(l.depois);
    const mudancas = antes && depois
      ? Object.keys(depois).filter((c) => JSON.stringify(antes[c]) !== JSON.stringify(depois[c]))
        .map((campo) => ({ campo, antes: antes[campo] ?? null, depois: depois[campo] ?? null }))
      : [];
    return {
      id: l.id, usuario_id: l.usuario_id, usuario_nome: l.usuario_nome, acao: l.acao, entidade: l.entidade,
      entidade_id: l.entidade_id, criado_em: l.criado_em, antes, depois, mudancas, motivo: l.motivo,
    };
  });
}

const listar = (entidade, entidadeId) => consultar('a.entidade = ? AND a.entidade_id = ?', [entidade, entidadeId]);

// Trilha do achado, incluindo o que foi feito nos seus planos de ação
const listarDoAchado = (achadoId) => consultar(
  `(a.entidade = 'achado' AND a.entidade_id = ?)
   OR (a.entidade = 'plano' AND a.entidade_id IN (SELECT id FROM planos_acao WHERE achado_id = ?))`,
  [achadoId, achadoId]
);

// Trilha da auditoria (programa de auditoria), incluindo o que foi feito nos achados atualmente vinculados a ela
const listarDaAuditoria = (auditoriaId) => consultar(
  `(a.entidade = 'auditoria' AND a.entidade_id = ?)
   OR (a.entidade = 'achado' AND a.entidade_id IN (SELECT id FROM achados WHERE auditoria_id = ?))`,
  [auditoriaId, auditoriaId]
);

// Vínculo de um achado com uma auditoria (de/para = id da auditoria ou null): fica na trilha das duas entidades
function registrarVinculo({ usuarioId, auditoriaId, achadoId, de, para }) {
  registrar({
    usuarioId, acao: 'editar', entidade: 'auditoria', entidadeId: auditoriaId,
    antes: { achado_vinculado: de === null ? null : achadoId }, depois: { achado_vinculado: para === null ? null : achadoId },
  });
  registrar({ usuarioId, acao: 'editar', entidade: 'achado', entidadeId: achadoId, antes: { auditoria_id: de }, depois: { auditoria_id: para } });
}

module.exports = { registrarVinculo, registrar, listar, listarDoAchado, listarDaAuditoria, estadoAchado, estadoPlano, estadoOrgao, estadoAuditoria };
