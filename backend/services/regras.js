// services/regras.js — regras de negócio em um só lugar (configuração e funções puras, sem banco).
const { ErroValidacao, ErroRegra } = require('../middleware/erros');
const relogio = require('./relogio');

// Toda a parametrização das regras fica neste objeto (documentada no README, seção "Regras de negócio")
const CONFIG = Object.freeze({
  slaDias: { 'Crítico': 15, 'Alto': 30, 'Médio': 60, 'Baixo': 90 },
  avisoVencimentoDias: 7,
  pesoSeveridade: { 'Crítico': 8, 'Alto': 5, 'Médio': 3, 'Baixo': 1 },
  risco: { incrementoPorAberto: 0.25, tetoMultiplicador: 2.0 },
  conformidade: {
    fatorAbertos: 2, penalidadeAtraso: 5, reincidenciaMinima: 3, penalidadeReincidencia: 10,
    bonusPorResolvido: 2, tetoBonus: 20, limiteBaixoRisco: 75, limiteMedioRisco: 50,
  },
  motivo: { min: 10, max: 500 },
});

const STATUS_ABERTOS = ['Em aberto', 'Em análise'];
const STATUS_ENCERRADOS = ['Implementado', 'Rejeitado'];
const estaAberto = (status) => STATUS_ABERTOS.includes(status);

// ---------- Máquina de estados do achado ----------
const TRANSICOES = {
  'Em aberto': ['Em análise'],
  'Em análise': ['Implementado', 'Rejeitado', 'Em aberto'],
  'Implementado': ['Em análise'], // reabertura
  'Rejeitado': ['Em análise'], // reabertura
};

const exigeMotivo = (de, para) => para === 'Rejeitado' || (STATUS_ENCERRADOS.includes(de) && para === 'Em análise');

// Devolve o motivo normalizado (ou null). Lança ErroRegra (409) ou ErroValidacao (400).
function validarTransicao(de, para, { motivo, planosPendentes = 0 } = {}) {
  if (de === para) return null;
  if (!TRANSICOES[de].includes(para)) {
    throw new ErroRegra(`Transição inválida: de "${de}" para "${para}". A partir de "${de}" é permitido: ${TRANSICOES[de].join(', ')}.`);
  }
  if (para === 'Implementado' && planosPendentes > 0) {
    throw new ErroRegra(`Não é possível marcar como Implementado: ${planosPendentes} plano(s) de ação ainda não concluído(s).`);
  }
  const texto = typeof motivo === 'string' ? motivo.trim() : '';
  if (motivo !== undefined && motivo !== null && typeof motivo !== 'string') throw new ErroValidacao('O motivo deve ser um texto.');
  if (texto.length > CONFIG.motivo.max) throw new ErroValidacao(`O motivo deve ter no máximo ${CONFIG.motivo.max} caracteres.`);
  if (exigeMotivo(de, para) && texto.length < CONFIG.motivo.min) {
    const oque = para === 'Rejeitado' ? 'Para rejeitar, informe a justificativa' : 'Para reabrir, informe o motivo';
    throw new ErroValidacao(`${oque} (mínimo de ${CONFIG.motivo.min} caracteres).`);
  }
  return texto || null;
}

// ---------- SLA ----------
// Prazo limite = dia da abertura + dias do SLA da severidade
const prazoLimite = (severidade, criadoEmUtc) => relogio.somarDias(relogio.dia(criadoEmUtc), CONFIG.slaDias[severidade]);

// Indicador do prazo; achados encerrados não têm indicador
function situacaoPrazo(limite, status, hoje = relogio.hoje()) {
  if (!limite || !estaAberto(status)) return { situacao_prazo: null, dias_restantes: null, dias_atraso: 0 };
  const restantes = relogio.diasEntre(hoje, limite);
  let situacao = 'No prazo';
  if (restantes < 0) situacao = 'Atrasado';
  else if (restantes <= CONFIG.avisoVencimentoDias) situacao = 'Vence em até 7 dias';
  return { situacao_prazo: situacao, dias_restantes: restantes, dias_atraso: Math.max(0, -restantes) };
}

// ---------- Índice de conformidade do órgão (0 a 100) ----------
function indiceConformidade({ pesoAbertos = 0, atrasados = 0, achadosValidos = 0, resolvidos = 0 }) {
  const c = CONFIG.conformidade;
  const componentes = {
    penalidade_abertos: c.fatorAbertos * pesoAbertos,
    penalidade_atrasos: c.penalidadeAtraso * atrasados,
    penalidade_reincidencia: achadosValidos >= c.reincidenciaMinima ? c.penalidadeReincidencia : 0,
    bonus_resolvidos: Math.min(c.tetoBonus, c.bonusPorResolvido * resolvidos),
  };
  const bruto = 100 - componentes.penalidade_abertos - componentes.penalidade_atrasos - componentes.penalidade_reincidencia
    + componentes.bonus_resolvidos;
  const indice = Math.max(0, Math.min(100, bruto));
  let classificacao = 'Alto risco';
  if (indice >= c.limiteBaixoRisco) classificacao = 'Baixo risco';
  else if (indice >= c.limiteMedioRisco) classificacao = 'Médio risco';
  return { indice, classificacao, componentes };
}

// ---------- Planos de ação ----------
function situacaoPlano(plano, hoje = relogio.hoje()) {
  const vencido = plano.status !== 'Concluído' && plano.prazo < hoje;
  return { vencido, dias_atraso: vencido ? relogio.diasEntre(plano.prazo, hoje) : 0 };
}

function progresso(total, concluidos) {
  return { total, concluidos, percentual: total ? Math.round((concluidos / total) * 100) : null };
}

// Sugestão (nunca automática) de encerrar o achado quando todos os planos terminaram
const sugerirImplementado = (status, total, concluidos) => estaAberto(status) && total > 0 && concluidos === total;

module.exports = {
  CONFIG, STATUS_ABERTOS, STATUS_ENCERRADOS, TRANSICOES, estaAberto, exigeMotivo, validarTransicao,
  prazoLimite, situacaoPrazo, indiceConformidade, situacaoPlano, progresso, sugerirImplementado,
};
