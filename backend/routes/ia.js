// routes/ia.js — recursos de IA local (Ollama): recomendação, análise de padrões, status e métricas
const express = require('express');
const db = require('../db');
const autenticarToken = require('../middleware/auth');
const { exigirAdmin } = autenticarToken;
const qualidadeIA = require('../services/qualidadeIA');
const { registrarUso } = require('../services/usoIA');
const ia = require('../services/ia');
const padroes = require('../services/padroes');
const semelhantes = require('../services/semelhantes');
const filtroIA = require('../services/filtroIA');
const classificador = require('../services/classificador');
const { ErroValidacao, tratarErro, asyncHandler } = require('../middleware/erros');
const relatorioExecutivo = require('../services/relatorioExecutivo');
const { limitarIAGeracao, limitarIASemelhantes } = require('../middleware/limiteTaxa');
const v = require('../services/validacao');
const { SEVERIDADES } = require('../services/dominio');
const regras = require('../services/regras');
const relogio = require('../services/relogio');
const { mesFortalezaSql } = require('../services/tempo');

const router = express.Router();
router.use(autenticarToken);

const SEVERIDADES_VALIDAS = SEVERIDADES;

// Responde erros de IA com o status HTTP correto (503/504/502); qualquer outro vira 500
function responderErro(res, erro, contexto) {
  if (erro instanceof ErroValidacao) {
    return res.status(400).json({ sucesso: false, erro: erro.message });
  }
  if (erro instanceof ia.ErroIA) {
    return res.status(erro.status).json({ sucesso: false, erro: erro.message });
  }
  console.error(`Erro em ${contexto}:`, erro);
  return res.status(500).json({ sucesso: false, erro: 'Erro interno ao usar a IA local.' });
}

router.get('/status', asyncHandler(async (req, res) => {
  const estado = await ia.status();
  return res.status(200).json({ sucesso: true, ...estado });
}));

// Recurso 1 — recomendação automática para um achado
router.post('/recomendacao', limitarIAGeracao, asyncHandler(async (req, res) => {
  let base_utilizada;
  let achado_id;
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['titulo', 'descricao', 'severidade', 'orgao_nome'], 'Título, descrição, severidade e órgão (nome e tipo) são obrigatórios.');
    // Exatamente os campos que serao enviados ao modelo
    base_utilizada = {
      titulo: v.texto(corpo.titulo, 'O título', { max: 200 }),
      descricao: v.texto(corpo.descricao, 'A descrição', { max: 4000, multilinha: true }),
      severidade: v.opcao(corpo.severidade, SEVERIDADES_VALIDAS, 'Severidade inválida'),
      orgao_nome: v.texto(corpo.orgao_nome, 'O nome do órgão', { max: v.LIMITES.nomeOrgao.max }),
      orgao_tipo: corpo.orgao_tipo ? v.texto(corpo.orgao_tipo, 'O tipo do órgão', { max: 50 }) : null,
    };
    achado_id = corpo.achado_id === undefined || corpo.achado_id === null ? null : v.inteiroPositivo(corpo.achado_id, 'achado_id');
  } catch (erro) {
    return responderErro(res, erro, 'recomendação');
  }

  try {
    const r = await ia.gerar(ia.promptRecomendacao(base_utilizada));
    const idAchado = achado_id && db.prepare('SELECT id FROM achados WHERE id = ?').get(achado_id) ? achado_id : null;
    // Mesmo filtro da severidade: sem lei/artigo/decreto e sem números que o achado não contenha (senão, mensagem padrão)
    const textoBase = [base_utilizada.titulo, base_utilizada.descricao, base_utilizada.orgao_nome, base_utilizada.orgao_tipo || ''].join(' ');
    let recomendacao = r.texto;
    let substituida = false;
    let truncada = false;
    if (filtroIA.avaliar(recomendacao, textoBase).invalido) {
      recomendacao = filtroIA.MSG_RECOMENDACAO_OMITIDA;
      substituida = true;
    } else {
      ({ texto: recomendacao, truncada } = filtroIA.limitarTamanho(recomendacao, v.LIMITES.recomendacao.max));
    }
    const usoId = registrarUso({ usuarioId: req.usuario.id, tipo: 'recomendacao', achadoId: idAchado, modelo: r.modelo, tempoMs: r.tempo_ms });
    if (substituida) db.prepare("UPDATE ia_uso SET resultado = 'descartada' WHERE id = ?").run(usoId); // nada utilizável foi oferecido
    return res.status(200).json({
      sucesso: true, recomendacao, substituida, truncada, modelo: r.modelo, tempo_ms: r.tempo_ms, base_utilizada, uso_id: usoId,
    });
  } catch (erro) {
    return responderErro(res, erro, 'recomendação');
  }
}));

// --- Severidade sugerida ---

// Classificador de severidade (Sprint VI). IA_MODO_SEVERIDADE escolhe o modo:
//   "llm" (padrão, conforme o benchmark): a severidade vem do LLM puro (critérios, sem exemplos); os achados parecidos só aparecem
//     como apoio (evidencias) e NÃO influenciam a decisão nem a confiança (confianca, concordancia, alerta e knn vêm nulos);
//   "hibrido": kNN por embeddings + LLM com exemplos dinâmicos; o código compara os dois e calcula a confiança final.
// O contrato anterior (severidade, justificativa, modelo, tempo_ms, base_utilizada, uso_id) continua; os campos novos são
// confianca, concordancia, alerta, knn, evidencias, modo e confianca_modelo.
router.post('/severidade', limitarIAGeracao, asyncHandler(async (req, res) => {
  let base_utilizada;
  let achadoId = null;
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['titulo', 'descricao'], 'Título e descrição são obrigatórios.');
    base_utilizada = {
      titulo: v.texto(corpo.titulo, 'O título', { max: 200 }),
      descricao: v.texto(corpo.descricao, 'A descrição', { max: 4000, multilinha: true }),
    };
    if (corpo.achado_id !== undefined && corpo.achado_id !== null) achadoId = v.inteiroPositivo(corpo.achado_id, 'achado_id');
  } catch (erro) {
    return responderErro(res, erro, 'severidade sugerida');
  }
  try {
    const modoConfigurado = classificador.modoSeveridade();
    const hibrido = modoConfigurado === 'hibrido';
    // 1) vizinhos: no modo híbrido entram no prompt; no modo llm servem só de apoio visual. Sem embeddings, segue só com o modelo
    let vizinhos = [];
    let tempoEmbedding = 0;
    let avisoEmbedding = null;
    try {
      const e = await ia.embedding(semelhantes.textoDoAchado(base_utilizada.titulo, base_utilizada.descricao));
      tempoEmbedding = e.tempo_ms;
      vizinhos = classificador.vizinhosMaisProximos(e.vetor, semelhantes.corpusClassificado(), { excluirId: achadoId });
    } catch (erroEmbedding) {
      if (!(erroEmbedding instanceof ia.ErroIA)) throw erroEmbedding;
      avisoEmbedding = 'Achados parecidos indisponíveis (modelo de embeddings fora do ar): a sugestão usa só o modelo.';
    }
    const knn = hibrido ? classificador.votoPonderado(vizinhos) : null;

    // 2) LLM com os critérios (e, no modo híbrido, os vizinhos como exemplos); saída estruturada (JSON Schema)
    const r = await ia.gerar(classificador.promptClassificacao(base_utilizada.titulo, base_utilizada.descricao, hibrido ? vizinhos : []),
      { temperature: 0.1, num_predict: 250, schema: classificador.SCHEMA_SEVERIDADE });
    const llm = classificador.interpretarSaida(r.texto, `${base_utilizada.titulo} ${base_utilizada.descricao}`);
    if (!llm) {
      return res.status(502).json({
        sucesso: false,
        erro: `A IA devolveu uma severidade inválida (esperado: ${SEVERIDADES_VALIDAS.join(', ')}). Escolha a severidade manualmente.`,
      });
    }

    // 3) severidade do LLM; no modo híbrido o código compara com o kNN e calcula a confiança final
    const final = hibrido ? classificador.combinar(llm, knn)
      : { severidade: llm.severidade, concordancia: null, confianca: null, alerta: null, aviso_base: null };
    const evidencias = vizinhos.map((n) => ({
      id: n.id, titulo: n.titulo, severidade: n.severidade, similaridade: Number(n.similaridade.toFixed(4)), percentual: Math.round(n.similaridade * 100),
    }));
    const tempoTotal = r.tempo_ms + tempoEmbedding;
    const modo = hibrido && knn ? 'hibrido' : 'llm';
    const usoId = registrarUso({
      usuarioId: req.usuario.id, tipo: 'severidade', modelo: r.modelo, tempoMs: tempoTotal, achadoId,
      detalhe: {
        modo, modo_configurado: modoConfigurado, concordancia: final.concordancia, confianca: final.confianca, confianca_modelo: llm.confianca_modelo,
        severidade_ia: llm.severidade, severidade_knn: knn ? knn.severidade : null, vizinhos: evidencias.map((e) => e.id), evidencias_exibidas: evidencias.length,
        tempo_llm_ms: r.tempo_ms, tempo_embedding_ms: tempoEmbedding, tokens: r.tokens,
      },
    });
    return res.status(200).json({
      sucesso: true,
      severidade: llm.severidade,
      justificativa: llm.justificativa,
      confianca: final.confianca,
      confianca_modelo: llm.confianca_modelo,
      concordancia: final.concordancia,
      alerta: final.alerta,
      aviso_base: final.aviso_base || avisoEmbedding,
      modo_configurado: modoConfigurado,
      knn: knn ? { severidade: knn.severidade, pontuacoes: knn.pontuacoes, k: classificador.K_VIZINHOS } : null,
      evidencias,
      modo,
      modelo: r.modelo,
      tempo_ms: tempoTotal,
      base_utilizada,
      uso_id: usoId,
    });
  } catch (erro) {
    return responderErro(res, erro, 'severidade sugerida');
  }
}));

// --- Prazo sugerido para um plano de ação ---

// Extrai o número de dias do texto do modelo; null se não for um inteiro entre 1 e o SLA da severidade
function interpretarPrazo(texto, maximo) {
  let obj = null;
  try { obj = JSON.parse(texto); } catch (e) {
    const trecho = texto.match(/\{[\s\S]*\}/);
    if (trecho) { try { obj = JSON.parse(trecho[0]); } catch (e2) { obj = null; } }
  }
  const dias = obj && typeof obj === 'object' ? obj.dias : null;
  return Number.isInteger(dias) && dias >= 1 && dias <= maximo ? dias : null;
}

// A IA só sugere: o código confere se o prazo cabe no SLA do achado; se não couber, usa o padrão (o próprio SLA)
router.post('/prazo-plano', limitarIAGeracao, asyncHandler(async (req, res) => {
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['achado_id', 'descricao'], 'Informe o achado e a descrição do plano.');
    const achadoId = v.inteiroPositivo(corpo.achado_id, 'achado_id');
    const descricao = v.texto(corpo.descricao, 'A descrição do plano', { ...v.LIMITES.planoDescricao, multilinha: true });
    const achado = db.prepare('SELECT * FROM vw_achados_detalhados WHERE id = ?').get(achadoId);
    if (!achado) return res.status(404).json({ sucesso: false, erro: 'Achado não encontrado.' });

    const sla = regras.CONFIG.slaDias[achado.severidade];
    const base_utilizada = { titulo: achado.titulo, severidade: achado.severidade, plano: descricao, maximo_dias: sla };
    const r = await ia.gerar(ia.promptPrazo(base_utilizada), { temperature: 0.2, num_predict: 60, json: true });
    const sugerido = interpretarPrazo(r.texto, sla);
    const dias = sugerido ?? sla;
    const usoId = registrarUso({ usuarioId: req.usuario.id, tipo: 'prazo', achadoId, modelo: r.modelo, tempoMs: r.tempo_ms });
    if (sugerido === null) db.prepare("UPDATE ia_uso SET resultado = 'descartada' WHERE id = ?").run(usoId);
    return res.status(200).json({
      sucesso: true,
      dias,
      prazo: relogio.somarDias(relogio.hoje(), dias),
      origem: sugerido === null ? 'padrao' : 'ia',
      aviso: sugerido === null
        ? `A IA não devolveu um prazo dentro do SLA (${sla} dias para ${achado.severidade}); foi usado o prazo padrão. Revise antes de salvar.`
        : 'Prazo sugerido pela IA. Revise antes de salvar: a decisão é do auditor.',
      modelo: r.modelo,
      tempo_ms: r.tempo_ms,
      base_utilizada,
      uso_id: usoId,
    });
  } catch (erro) {
    return responderErro(res, erro, 'prazo sugerido');
  }
}));

// --- Achados semelhantes (embeddings + cosseno) ---
router.get('/semelhantes', limitarIASemelhantes, asyncHandler(async (req, res) => {
  try {
    v.exigir(req.query, ['titulo', 'descricao'], 'Título e descrição são obrigatórios.');
    const titulo = v.texto(req.query.titulo, 'O título', { max: 200 });
    const descricao = v.texto(req.query.descricao, 'A descrição', { max: 4000, multilinha: true });
    const orgaoId = req.query.orgao_id === undefined ? undefined : v.inteiroQuery(req.query.orgao_id, 'orgao_id');
    const excluirId = req.query.excluir_id === undefined ? undefined : v.inteiroQuery(req.query.excluir_id, 'excluir_id');
    const r = await semelhantes.buscarSemelhantes(titulo, descricao, { orgaoId, excluirId });
    return res.status(200).json({ sucesso: true, modelo: ia.modeloEmbedding(), ...r });
  } catch (erro) {
    return responderErro(res, erro, 'achados semelhantes');
  }
}));

// Estatísticas calculadas por SQL (sem IA) — são elas que vão para o modelo
function calcularEstatisticas() {
  const mapa = (linhas) => Object.fromEntries(linhas.map((l) => [l.chave, l.total]));
  const total = db.prepare('SELECT COUNT(*) AS total FROM vw_achados_detalhados').get().total;
  return {
    total_achados: total,
    em_aberto: db.prepare("SELECT COUNT(*) AS total FROM vw_achados_detalhados WHERE status = 'Em aberto'").get().total,
    por_severidade: mapa(db.prepare(
      'SELECT severidade AS chave, COUNT(*) AS total FROM vw_achados_detalhados GROUP BY severidade ORDER BY total DESC').all()),
    por_tipo_orgao: mapa(db.prepare(
      'SELECT orgao_tipo AS chave, COUNT(*) AS total FROM vw_achados_detalhados GROUP BY orgao_tipo ORDER BY total DESC').all()),
    orgaos_reincidentes: db.prepare(
      `SELECT nome, tipo, total_achados AS total FROM vw_resumo_orgaos
       WHERE total_achados >= 3 ORDER BY total_achados DESC, nome ASC`).all(),
    por_mes: mapa(db.prepare(
      `SELECT ${mesFortalezaSql('criado_em')} AS chave, COUNT(*) AS total
       FROM vw_achados_detalhados GROUP BY chave ORDER BY chave ASC`).all()),
  };
}

// Recurso 2 — análise de padrões
router.get('/padroes', limitarIAGeracao, asyncHandler(async (req, res) => {
  try {
    const estatisticas = calcularEstatisticas();
    if (estatisticas.total_achados === 0) {
      return res.status(400).json({ sucesso: false, erro: 'Não há achados cadastrados para analisar.' });
    }
    // Os fatos (comparações, rankings, percentuais) são calculados aqui, não pelo modelo
    const { fatos, meta } = padroes.montarFatosEMeta(estatisticas);
    const r = await ia.gerar(ia.promptPadroes(fatos), { temperature: 0.2, num_predict: 400 });
    // A resposta só é aceita se citar números presentes nos fatos
    const validacao = padroes.validarAnalise(r.texto, fatos, meta);
    const usoId = registrarUso({ usuarioId: req.usuario.id, tipo: 'padroes', modelo: r.modelo, tempoMs: r.tempo_ms });
    return res.status(200).json({
      sucesso: true,
      estatisticas,
      fatos,
      analise: validacao.analise,
      interpretado: validacao.interpretado,
      linhas_descartadas: validacao.descartadas,
      linhas_substituidas: validacao.substituidas,
      modelo: r.modelo,
      tempo_ms: r.tempo_ms,
      uso_id: usoId,
    });
  } catch (erro) {
    return responderErro(res, erro, 'análise de padrões');
  }
}));

// O frontend informa se o auditor aceitou ou descartou a sugestão
router.post('/uso/:id/resultado', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const { resultado } = v.corpoJson(req);
    if (!['aceita', 'descartada'].includes(resultado)) {
      return res.status(400).json({ sucesso: false, erro: "Resultado inválido. Opções: 'aceita' ou 'descartada'." });
    }
    const uso = db.prepare('SELECT id, usuario_id FROM ia_uso WHERE id = ?').get(id);
    if (!uso) return res.status(404).json({ sucesso: false, erro: 'Registro de uso da IA não encontrado.' });
    if (uso.usuario_id !== req.usuario.id) {
      return res.status(403).json({ sucesso: false, erro: 'Você só pode registrar o resultado de sugestões geradas por você.' });
    }
    db.prepare('UPDATE ia_uso SET resultado = ? WHERE id = ?').run(resultado, uso.id);
    return res.status(200).json({ sucesso: true, mensagem: 'Resultado registrado.' });
  } catch (erro) {
    return responderErro(res, erro, 'registro do resultado da IA');
  }
});

// Resumo executivo de uma auditoria (Sprint VI, item D): fatos do SQL + narrativa curta da IA, validada em código.
// Se a IA falhar ou for reprovada, a narrativa é um texto fixo montado com os mesmos fatos (nunca devolve 503 por isso).
router.get('/relatorio-auditoria/:id', limitarIAGeracao, asyncHandler(async (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const r = await relatorioExecutivo.gerarRelatorio({ auditoriaId: id, gerar: (p, o) => ia.gerar(p, o) });
    if (!r) return res.status(404).json({ sucesso: false, erro: 'Auditoria não encontrada.' });
    const usoId = registrarUso({
      usuarioId: req.usuario.id, tipo: 'relatorio', modelo: r.modelo || ia.configuracao().modelo, tempoMs: r.tempo_ms,
      detalhe: { auditoria_id: id, gerada_por_ia: r.gerada_por_ia, motivo_fallback: r.motivo_fallback, fatos: r.fatos.length, tentativas: r.tentativas, tempo_ia_ms: r.tempo_ia_ms },
    });
    return res.status(200).json({
      sucesso: true,
      auditoria: { id: r.auditoria.id, titulo: r.auditoria.titulo, orgao_nome: r.auditoria.orgao_nome, status: r.auditoria.status },
      indicadores: r.indicadores,
      fatos: r.fatos,
      narrativa: r.narrativa,
      gerada_por_ia: r.gerada_por_ia,
      aviso: r.gerada_por_ia
        ? 'Resumo gerado por IA, revise: os números vêm do banco e foram conferidos em código contra os fatos abaixo.'
        : 'A IA não gerou um resumo válido; o texto abaixo foi montado em código com os mesmos fatos do banco.',
      modelo: r.modelo, tempo_ms: r.tempo_ms, uso_id: usoId,
    });
  } catch (erro) {
    return tratarErro(res, erro, 'resumo executivo da auditoria', 'Erro interno ao gerar o resumo executivo.');
  }
}));

// Tela "Qualidade da IA" (somente administrador): aceitação/descarte por tipo de uso, tempos, modelo atual e último benchmark
router.get('/qualidade', exigirAdmin, asyncHandler(async (req, res) => {
  const estado = await ia.status();
  return res.status(200).json({
    sucesso: true,
    modelo_atual: { modelo: estado.modelo, embedding: estado.modelo_embedding, disponivel: estado.disponivel, instalado: estado.modelo_instalado, url: estado.url },
    ...qualidadeIA.qualidade(),
  });
}));

router.get('/metricas', (req, res) => {
  try {
    const m = db.prepare(
      `SELECT COUNT(*) AS total_usos,
              COALESCE(ROUND(AVG(tempo_ms)), 0) AS tempo_medio_ms,
              COALESCE(SUM(resultado = 'aceita'), 0) AS aceitas,
              COALESCE(SUM(resultado = 'descartada'), 0) AS descartadas,
              COALESCE(SUM(resultado = 'pendente'), 0) AS pendentes
       FROM ia_uso`
    ).get();
    const por_tipo = { recomendacao: 0, padroes: 0, severidade: 0, prazo: 0, importacao: 0, pergunta: 0, relatorio: 0 };
    db.prepare('SELECT tipo, COUNT(*) AS total FROM ia_uso GROUP BY tipo').all().forEach((l) => { por_tipo[l.tipo] = l.total; });
    const decididas = m.aceitas + m.descartadas;
    return res.status(200).json({
      sucesso: true,
      total_usos: m.total_usos,
      tempo_medio_ms: m.tempo_medio_ms,
      aceitas: m.aceitas,
      descartadas: m.descartadas,
      pendentes: m.pendentes,
      por_tipo,
      // taxa sobre as sugestões em que o auditor decidiu (aceitou ou descartou); null se ainda nao ha decisoes
      taxa_aceitacao: decididas > 0 ? Math.round((m.aceitas / decididas) * 100) : null,
    });
  } catch (erro) {
    console.error('Erro ao calcular métricas da IA:', erro);
    return res.status(500).json({ sucesso: false, erro: 'Erro interno ao calcular as métricas.' });
  }
});

module.exports = router;
