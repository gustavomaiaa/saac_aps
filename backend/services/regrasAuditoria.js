// services/regrasAuditoria.js — regras de negócio das Auditorias (funções puras, sem banco).
// Estados: Planejada → Em execução → Concluída; Planejada ou Em execução → Cancelada (com justificativa);
// Concluída e Cancelada são finais: só um administrador reabre (volta para "Em execução"), sempre com motivo.
const { ErroValidacao, ErroRegra } = require('../middleware/erros');
const regras = require('./regras');

const FINAIS = ['Concluída', 'Cancelada'];
const TRANSICOES = {
  'Planejada': ['Em execução', 'Cancelada'],
  'Em execução': ['Concluída', 'Cancelada'],
  'Concluída': [],
  'Cancelada': [],
};
const DESTINO_REABERTURA = 'Em execução';

const estaEncerrada = (status) => FINAIS.includes(status);

// Estados para onde essa pessoa pode mover a auditoria (finais: só administrador, e só para reabrir)
const transicoesPermitidas = (status, perfil) => (estaEncerrada(status)
  ? (perfil === 'admin' ? [DESTINO_REABERTURA] : [])
  : TRANSICOES[status] || []);

// Valida a mudança de status e devolve o motivo normalizado (ou null).
// ErroRegra (409) para transição inválida ou conclusão sem os requisitos; ErroValidacao (400) para motivo ausente.
// `contexto` = { perfil, totalAchados, semAchadosJustificativa, criticosSemPlano }
function validarTransicao(de, para, { motivo, perfil, totalAchados = 0, semAchadosJustificativa = null, criticosSemPlano = 0 } = {}) {
  if (de === para) return null;
  if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') throw new ErroValidacao('O motivo deve ser um texto.');
  const texto = typeof motivo === 'string' ? motivo.trim() : '';
  if (texto.length > regras.CONFIG.motivo.max) throw new ErroValidacao(`O motivo deve ter no máximo ${regras.CONFIG.motivo.max} caracteres.`);

  if (estaEncerrada(de)) {
    if (para !== DESTINO_REABERTURA) {
      throw new ErroRegra(`Transição inválida: "${de}" é um estado final. Só é possível reabrir (para "${DESTINO_REABERTURA}").`);
    }
    if (perfil !== 'admin') {
      const erro = new ErroRegra(`Somente um administrador pode reabrir uma auditoria ${de === 'Concluída' ? 'concluída' : 'cancelada'}.`);
      erro.status = 403;
      throw erro;
    }
  } else if (!TRANSICOES[de].includes(para)) {
    throw new ErroRegra(`Transição inválida: de "${de}" para "${para}". A partir de "${de}" é permitido: ${TRANSICOES[de].join(', ')}.`);
  }

  const exigeMotivo = para === 'Cancelada' || estaEncerrada(de);
  if (exigeMotivo && texto.length < regras.CONFIG.motivo.min) {
    const oque = para === 'Cancelada' ? 'Para cancelar, informe a justificativa' : 'Para reabrir, informe o motivo';
    throw new ErroValidacao(`${oque} (mínimo de ${regras.CONFIG.motivo.min} caracteres).`);
  }

  if (para === 'Concluída') {
    const justificada = typeof semAchadosJustificativa === 'string' && semAchadosJustificativa.trim().length >= regras.CONFIG.motivo.min;
    if (totalAchados === 0 && !justificada) {
      throw new ErroRegra('Não é possível concluir: a auditoria não tem achados vinculados. Vincule ao menos um achado ou informe a justificativa de "sem achados" (mínimo de 10 caracteres).');
    }
    if (criticosSemPlano > 0) {
      throw new ErroRegra(`Não é possível concluir: ${criticosSemPlano} achado(s) Crítico(s) "Em aberto" sem plano de ação.`);
    }
  }
  return texto || null;
}

// O período não pode terminar antes de começar (datas AAAA-MM-DD já validadas)
function validarPeriodo(inicio, fim) {
  if (fim < inicio) throw new ErroValidacao('O fim do período não pode ser anterior ao início.');
}

// Um achado só entra na auditoria do mesmo órgão, e só enquanto ela não estiver encerrada.
function validarVinculo(auditoria, orgaoDoAchado) {
  if (estaEncerrada(auditoria.status)) {
    throw new ErroRegra(`Não é possível vincular achados: a auditoria está "${auditoria.status}".`);
  }
  if (auditoria.orgao_id !== orgaoDoAchado) {
    throw new ErroRegra('O achado precisa ser do mesmo órgão da auditoria.');
  }
}

module.exports = { TRANSICOES, FINAIS, DESTINO_REABERTURA, estaEncerrada, transicoesPermitidas, validarTransicao, validarPeriodo, validarVinculo };
