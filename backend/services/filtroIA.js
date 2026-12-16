// Se o texto da IA citar norma ou número que não está no achado, é substituído por uma mensagem padrão.
const { numeros } = require('./padroes');

const RE_REFERENCIA_NORMATIVA = /\b(leis?|artigos?|art\.|decretos?|incisos?|par[áa]grafos?|portarias?|resolu[çc][ãõ]\w*|instru[çc][ãõ]o normativa|medidas? provis[óo]rias?)\b|§/i;

const MSG_RECOMENDACAO_OMITIDA = 'Recomendação omitida: o modelo citou lei, artigo, decreto ou números ausentes do achado. '
  + 'Escreva a recomendação manualmente ou gere novamente.';
const MSG_JUSTIFICATIVA_OMITIDA = 'Justificativa omitida: o modelo citou referências ou números ausentes do texto do achado.';

// Números presentes em `textoBase` (o que o usuário informou) são permitidos.
function avaliar(texto, textoBase) {
  const permitidos = new Set(numeros(String(textoBase)));
  const citaReferencia = RE_REFERENCIA_NORMATIVA.test(texto);
  const numeroInventado = numeros(texto).some((n) => !permitidos.has(n));
  return { citaReferencia, numeroInventado, invalido: citaReferencia || numeroInventado };
}

function limitarTamanho(texto, max) {
  if (texto.length <= max) return { texto, truncada: false };
  const corte = texto.slice(0, max);
  const fim = Math.max(corte.lastIndexOf('.'), corte.lastIndexOf('!'), corte.lastIndexOf('?'));
  return { texto: fim > max * 0.5 ? corte.slice(0, fim + 1) : `${corte.slice(0, max - 1).trimEnd()}…`, truncada: true };
}

// Remove tags <achado> do texto do usuário, para ele não fechar o bloco de dados no prompt.
function neutralizarDelimitador(texto) {
  return String(texto).replace(/<\s*\/?\s*(achado|exemplo|texto|relatorio|pergunta)\b[^>]*>/gi, '');
}

module.exports = {
  avaliar, limitarTamanho, neutralizarDelimitador, RE_REFERENCIA_NORMATIVA, MSG_RECOMENDACAO_OMITIDA, MSG_JUSTIFICATIVA_OMITIDA,
};
