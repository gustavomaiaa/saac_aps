// routes/iaPerguntas.js — "Pergunte ao SAAC" (Sprint VI, item C): POST /api/ia/perguntar
// O modelo só escolhe ferramentas de uma lista fixa; os números vêm do banco (SQL no código) e a resposta é validada.
const express = require('express');
const autenticarToken = require('../middleware/auth');
const ia = require('../services/ia');
const perguntas = require('../services/perguntas');
const { registrarUso } = require('../services/usoIA');
const { tratarErro, asyncHandler } = require('../middleware/erros');
const { limitarIAGeracao } = require('../middleware/limiteTaxa');
const v = require('../services/validacao');

const router = express.Router();
router.use(autenticarToken);

router.post('/', limitarIAGeracao, asyncHandler(async (req, res) => {
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['pergunta'], 'A pergunta é obrigatória.');
    const pergunta = v.texto(corpo.pergunta, 'A pergunta', { min: 5, max: perguntas.MAX_PERGUNTA });
    const r = await perguntas.perguntar({ pergunta, gerar: (p, o) => ia.gerar(p, o) });
    // O texto da pergunta NÃO é guardado: só o modo, as ferramentas usadas e as métricas
    const usoId = registrarUso({
      usuarioId: req.usuario.id, tipo: 'pergunta', modelo: r.modelo || ia.configuracao().modelo, tempoMs: r.tempo_ms,
      detalhe: { modo: r.modo, ferramentas: r.ferramentas, tentativas: r.tentativas, redigida_pela_ia: Boolean(r.redigida_pela_ia), tempo_ia_ms: r.tempo_ia_ms, caracteres: pergunta.length },
    });
    return res.status(200).json({
      sucesso: true,
      resposta: r.resposta,
      modo: r.modo,
      respondida: r.modo === 'llm' || r.modo === 'regras',
      fontes: r.fontes.map((f) => ({ n: f.n, ferramenta: f.ferramenta, fato: f.fato, consulta: f.consulta, parametros: f.parametros })),
      ferramentas_executadas: r.ferramentas,
      aviso: 'Resposta gerada por IA a partir de consultas ao banco, revise as fontes. Números e referências foram validados em código.',
      modelo: r.modelo, tempo_ms: r.tempo_ms, uso_id: usoId,
    });
  } catch (erro) {
    if (erro instanceof ia.ErroIA) return res.status(erro.status).json({ sucesso: false, erro: erro.message });
    return tratarErro(res, erro, 'pergunta ao SAAC', 'Erro interno ao responder a pergunta.');
  }
}));

module.exports = router;
