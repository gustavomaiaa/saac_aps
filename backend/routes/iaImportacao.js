// routes/iaImportacao.js — importar achados de um relatório de auditoria com IA local (Sprint VI, item B).
//   POST /api/ia/importar            → analisa o texto e devolve CANDIDATOS (nada é gravado)
//   POST /api/ia/importar/confirmar  → grava SOMENTE os candidatos que o auditor revisou e selecionou (transação)
const express = require('express');
const db = require('../db');
const autenticarToken = require('../middleware/auth');
const ia = require('../services/ia');
const semelhantes = require('../services/semelhantes');
const importacao = require('../services/importacao');
const regrasAud = require('../services/regrasAuditoria');
const achadosCrud = require('../services/achadosCrud');
const { registrarUso } = require('../services/usoIA');
const { ErroValidacao, ErroRegra, tratarErro, asyncHandler } = require('../middleware/erros');
const { limitarIAGeracao } = require('../middleware/limiteTaxa');
const v = require('../services/validacao');

const router = express.Router();
router.use(autenticarToken);

const MAX_SELECIONADOS = 50;

function responder(res, erro, contexto) {
  if (erro instanceof ia.ErroIA) return res.status(erro.status).json({ sucesso: false, erro: erro.message });
  return tratarErro(res, erro, contexto, 'Erro interno ao importar o relatório.');
}

// A auditoria que recebe os achados: precisa existir e não estar encerrada
function auditoriaDestino(id) {
  const aud = db.prepare('SELECT id, orgao_id, titulo, status FROM auditorias WHERE id = ? AND excluido = 0').get(id);
  if (!aud) throw new ErroValidacao('Auditoria informada não existe.');
  if (regrasAud.estaEncerrada(aud.status)) throw new ErroRegra(`Não é possível importar achados: a auditoria está "${aud.status}".`);
  return aud;
}

router.post('/', limitarIAGeracao, asyncHandler(async (req, res) => {
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['texto', 'auditoria_id'], 'O texto do relatório e a auditoria de destino são obrigatórios.');
    const texto = v.texto(corpo.texto, 'O texto do relatório', { max: importacao.LIMITE_CARACTERES, min: 50, multilinha: true });
    const aud = auditoriaDestino(v.inteiroPositivo(corpo.auditoria_id, 'Auditoria'));

    const corpus = semelhantes.corpusClassificado().filter((x) => x.orgao_id === aud.orgao_id);
    const r = await importacao.extrair({
      texto, gerar: (p, o) => ia.gerar(p, o), embed: (t) => ia.embedding(t), corpus, limiarDuplicidade: semelhantes.limiarDuplicidade(),
    });
    const descartadosPorMotivo = {};
    r.descartados.forEach((d) => { descartadosPorMotivo[d.motivo.split(' (')[0]] = (descartadosPorMotivo[d.motivo.split(' (')[0]] || 0) + 1; });
    const usoId = registrarUso({
      usuarioId: req.usuario.id, tipo: 'importacao', modelo: r.modelo || ia.configuracao().modelo, tempoMs: r.tempo_ms,
      detalhe: {
        auditoria_id: aud.id, caracteres: texto.length, blocos: r.blocos, blocos_invalidos: r.blocos_invalidos, brutos: r.brutos,
        candidatos: r.candidatos.length, descartados: r.descartados.length, motivos: descartadosPorMotivo,
        duplicatas: r.candidatos.filter((c) => c.possivel_duplicata).length, tokens: r.tokens,
      },
    });
    return res.status(200).json({
      sucesso: true,
      auditoria: { id: aud.id, titulo: aud.titulo, orgao_id: aud.orgao_id },
      candidatos: r.candidatos,
      descartados: r.descartados,
      resumo: { blocos: r.blocos, blocos_invalidos: r.blocos_invalidos, caracteres: texto.length, limite_caracteres: importacao.LIMITE_CARACTERES },
      aviso_duplicatas: r.duplicatas_indisponiveis ? 'Não foi possível verificar duplicatas (modelo de embeddings indisponível).' : null,
      aviso: 'Candidatos gerados por IA, revise cada um antes de gravar: nada foi salvo ainda.',
      modelo: r.modelo, tempo_ms: r.tempo_ms, uso_id: usoId,
    });
  } catch (erro) {
    return responder(res, erro, 'importação de relatório');
  }
}));

router.post('/confirmar', asyncHandler(async (req, res) => {
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['auditoria_id', 'uso_id', 'achados'], 'Auditoria, uso da IA e achados selecionados são obrigatórios.');
    if (!Array.isArray(corpo.achados) || corpo.achados.length < 1 || corpo.achados.length > MAX_SELECIONADOS) {
      throw new ErroValidacao(`Selecione de 1 a ${MAX_SELECIONADOS} achados para gravar.`);
    }
    const aud = auditoriaDestino(v.inteiroPositivo(corpo.auditoria_id, 'Auditoria'));
    const usoId = v.inteiroPositivo(corpo.uso_id, 'Uso da IA');
    const uso = db.prepare("SELECT id, usuario_id, resultado, detalhe FROM ia_uso WHERE id = ? AND tipo = 'importacao'").get(usoId);
    if (!uso || uso.usuario_id !== req.usuario.id) throw new ErroValidacao('Análise de importação não encontrada para este usuário.');
    if (uso.resultado !== 'pendente') throw new ErroRegra('Esta análise já foi decidida (gravada ou descartada). Analise o relatório novamente para importar de novo.');
    if (JSON.parse(uso.detalhe || '{}').auditoria_id !== aud.id) throw new ErroValidacao('Esta análise foi feita para outra auditoria.');

    // Mesma validação central do cadastro manual, item a item, ANTES de gravar qualquer coisa
    const dados = corpo.achados.map((a, i) => {
      if (!a || typeof a !== 'object') throw new ErroValidacao(`Achado ${i + 1}: formato inválido.`);
      try {
        return v.validarAchado({ titulo: a.titulo, descricao: a.descricao, severidade: a.severidade, recomendacao: a.recomendacao, orgao_id: aud.orgao_id }, { statusObrigatorio: false });
      } catch (erro) {
        if (erro instanceof ErroValidacao) throw new ErroValidacao(`Achado ${i + 1}: ${erro.message}`);
        throw erro;
      }
    });

    const ids = [];
    db.exec('BEGIN');
    try {
      for (const d of dados) {
        ids.push(achadosCrud.inserirAchado({ ...d, status: 'Em aberto' }, req.usuario.id, {
          auditoriaId: aud.id, origem: `Importado por IA (relatório) — análise nº ${usoId}`,
        }));
      }
      db.prepare("UPDATE ia_uso SET resultado = 'aceita', detalhe = json_set(COALESCE(detalhe, '{}'), '$.gravados', ?) WHERE id = ?").run(ids.length, usoId);
      db.exec('COMMIT');
    } catch (erroTransacao) {
      db.exec('ROLLBACK'); // nenhum achado fica gravado se qualquer um falhar
      throw erroTransacao;
    }
    ids.forEach((id) => semelhantes.atualizarEmbeddingEmSegundoPlano(id));
    return res.status(201).json({
      sucesso: true, mensagem: `${ids.length} achado(s) gravado(s) na auditoria "${aud.titulo}".`, ids, auditoria_id: aud.id,
    });
  } catch (erro) {
    return responder(res, erro, 'confirmação da importação');
  }
}));

module.exports = router;
