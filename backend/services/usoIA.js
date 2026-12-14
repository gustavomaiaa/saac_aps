// services/usoIA.js — registro de cada uso da IA em ia_uso (tipo, modelo, tempo, resultado e métricas)
const db = require('../db');

// `detalhe`: métricas do uso em JSON (modo, concordância, tempos...). Nunca guarda o texto digitado pelo usuário.
function registrarUso({ usuarioId, tipo, achadoId, modelo, tempoMs, detalhe }) {
  const r = db.prepare(
    'INSERT INTO ia_uso (usuario_id, tipo, achado_id, modelo, tempo_ms, detalhe) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(usuarioId, tipo, achadoId || null, modelo, tempoMs, detalhe ? JSON.stringify(detalhe) : null);
  return Number(r.lastInsertRowid);
}

module.exports = { registrarUso };
