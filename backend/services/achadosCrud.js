// Não valida nem abre transação: isso fica com quem chama.
const db = require('../db');
const regras = require('./regras');
const relogio = require('./relogio');
const auditoria = require('./auditoria');

// `origem` vai como motivo do registro de criação na trilha.
function inserirAchado(dados, usuarioId, { auditoriaId = null, origem = null } = {}) {
  const criadoEm = relogio.agoraSql();
  const status = dados.status || 'Em aberto';
  const resultado = db.prepare(
    `INSERT INTO achados (titulo, descricao, severidade, status, orgao_id, criado_por_id, recomendacao, criado_em, prazo_limite, auditoria_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(dados.titulo, dados.descricao, dados.severidade, status, dados.orgao_id, usuarioId, dados.recomendacao ?? null,
    criadoEm, regras.prazoLimite(dados.severidade, criadoEm), auditoriaId);
  const id = Number(resultado.lastInsertRowid);
  auditoria.registrar({
    usuarioId, acao: 'criar', entidadeId: id, motivo: origem,
    depois: auditoria.estadoAchado({ ...dados, status, recomendacao: dados.recomendacao ?? null }),
  });
  if (auditoriaId !== null) auditoria.registrarVinculo({ usuarioId, auditoriaId, achadoId: id, de: null, para: auditoriaId });
  return id;
}

module.exports = { inserirAchado };
