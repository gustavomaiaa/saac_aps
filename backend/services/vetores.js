// 0 se os tamanhos diferem ou algum vetor é nulo.
function cosseno(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) return 0;
  let produto = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    produto += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return produto / (Math.sqrt(na) * Math.sqrt(nb));
}

// Achados e consultas usam o mesmo formato, para os vetores serem comparáveis.
function textoDoAchado(titulo, descricao) {
  return `search_document: ${String(titulo).trim()}. ${String(descricao).trim()}`;
}

module.exports = { cosseno, textoDoAchado };
