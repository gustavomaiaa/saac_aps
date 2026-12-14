// services/texto.js — normalização de texto para a busca: minúsculas e sem diacríticos (acento, cedilha, til).
// "Licitação", "LICITACAO" e "licitaçao" viram todos "licitacao".
function normalizarBusca(texto) {
  if (texto === null || texto === undefined) return '';
  return String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

module.exports = { normalizarBusca };
