// services/qualidadeIA.js — indicadores de qualidade da IA para a tela "Qualidade da IA" (somente admin).
// Tudo vem do registro de uso (ia_uso) e do último benchmark gravado por `npm run ia:avaliar`.
const fs = require('node:fs');
const path = require('node:path');
const db = require('../db');
const { TIPOS_IA } = db;

const arquivoAvaliacao = () => process.env.SAAC_AVALIACAO_JSON || path.join(__dirname, '..', '..', 'docs', 'ia', 'avaliacao.json');
const percentual = (parte, total) => (total > 0 ? Math.round((parte / total) * 100) : null);

function usoPorTipo() {
  const linhas = db.prepare(
    `SELECT tipo, COUNT(*) AS total, COALESCE(SUM(resultado = 'aceita'), 0) AS aceitas,
            COALESCE(SUM(resultado = 'descartada'), 0) AS descartadas, COALESCE(SUM(resultado = 'pendente'), 0) AS pendentes,
            COALESCE(ROUND(AVG(tempo_ms)), 0) AS tempo_medio_ms
     FROM ia_uso GROUP BY tipo`
  ).all();
  const mapa = new Map(linhas.map((l) => [l.tipo, l]));
  return TIPOS_IA.map((tipo) => {
    const l = mapa.get(tipo) || { total: 0, aceitas: 0, descartadas: 0, pendentes: 0, tempo_medio_ms: 0 };
    const decididas = l.aceitas + l.descartadas;
    return {
      tipo, total: l.total, aceitas: l.aceitas, descartadas: l.descartadas, pendentes: l.pendentes, tempo_medio_ms: l.tempo_medio_ms,
      taxa_aceitacao: percentual(l.aceitas, decididas), taxa_descarte: percentual(l.descartadas, decididas),
    };
  });
}

// Severidade híbrida: quanto o auditor aceita quando IA e vizinhos concordam ou divergem
function severidadeHibrida() {
  const linhas = db.prepare(
    `SELECT json_extract(detalhe, '$.confianca') AS confianca, COUNT(*) AS total,
            COALESCE(SUM(resultado = 'aceita'), 0) AS aceitas, COALESCE(SUM(resultado = 'descartada'), 0) AS descartadas
     FROM ia_uso WHERE tipo = 'severidade' AND detalhe IS NOT NULL GROUP BY confianca`
  ).all();
  return Object.fromEntries(linhas.filter((l) => l.confianca).map((l) => [l.confianca, {
    total: l.total, aceitas: l.aceitas, descartadas: l.descartadas, taxa_aceitacao: percentual(l.aceitas, l.aceitas + l.descartadas),
  }]));
}

function ultimoBenchmark() {
  let bruto;
  try { bruto = JSON.parse(fs.readFileSync(arquivoAvaliacao(), 'utf8')); } catch (e) { return null; }
  if (!bruto || typeof bruto !== 'object' || !bruto.modelos) return null;
  const resumo = [];
  if (bruto.knn) resumo.push({ modelo: '— (sem LLM)', modo: 'knn', acuracia: bruto.knn.acuracia, erro_ordinal_medio: bruto.knn.erro_ordinal_medio, tempo_medio_ms: bruto.knn.tempo_medio_ms, taxa_invalida: null });
  for (const [modelo, modos] of Object.entries(bruto.modelos)) {
    for (const modo of ['llm', 'hibrido']) {
      const m = modos[modo];
      if (m) resumo.push({ modelo, modo, acuracia: m.acuracia, erro_ordinal_medio: m.erro_ordinal_medio, tempo_medio_ms: m.tempo_medio_ms, taxa_invalida: m.taxa_invalida });
    }
  }
  return { gerado_em: bruto.gerado_em, itens: bruto.itens, k: bruto.k, amostra: bruto.amostra || null, maquina: bruto.maquina || null, escolhido: bruto.escolhido || null, resumo };
}

function qualidade() {
  const por_tipo = usoPorTipo();
  const soma = (campo) => por_tipo.reduce((a, t) => a + t[campo], 0);
  const aceitas = soma('aceitas');
  const descartadas = soma('descartadas');
  const tempo = db.prepare('SELECT COALESCE(ROUND(AVG(tempo_ms)), 0) AS m FROM ia_uso').get().m;
  return {
    geral: { total_usos: soma('total'), aceitas, descartadas, pendentes: soma('pendentes'), taxa_aceitacao: percentual(aceitas, aceitas + descartadas), tempo_medio_ms: tempo },
    por_tipo,
    por_modelo: db.prepare('SELECT modelo, COUNT(*) AS total, ROUND(AVG(tempo_ms)) AS tempo_medio_ms FROM ia_uso GROUP BY modelo ORDER BY total DESC').all(),
    severidade_por_confianca: severidadeHibrida(),
    benchmark: ultimoBenchmark(),
  };
}

module.exports = { qualidade, ultimoBenchmark };
