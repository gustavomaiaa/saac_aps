// Neutraliza injeção de fórmula no Excel (=, +, -, @).
function celulaCsv(valor) {
  let texto = valor === null || valor === undefined ? '' : String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

function montarCsv(cabecalho, linhas) {
  return '﻿' + [cabecalho.join(';'), ...linhas.map((l) => l.map(celulaCsv).join(';'))].join('\r\n') + '\r\n';
}

module.exports = { celulaCsv, montarCsv };
