function normalizarBusca(texto) {
  if (texto === null || texto === undefined) return '';
  return String(texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

module.exports = { normalizarBusca };
