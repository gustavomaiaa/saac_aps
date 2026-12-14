// services/csv.js — exportação CSV (UTF-8 com BOM, separador ';'), usada pelos achados e pelas auditorias.

// Escapa uma célula de CSV. Também neutraliza "injeção de fórmula" do Excel (=, +, -, @).
function celulaCsv(valor) {
  let texto = valor === null || valor === undefined ? '' : String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[;"\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

// cabecalho: lista de títulos; linhas: lista de listas de valores
function montarCsv(cabecalho, linhas) {
  return '﻿' + [cabecalho.join(';'), ...linhas.map((l) => l.map(celulaCsv).join(';'))].join('\r\n') + '\r\n';
}

module.exports = { celulaCsv, montarCsv };
