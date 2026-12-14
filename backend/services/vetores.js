// services/vetores.js — operações puras com vetores de embeddings (sem banco, sem rede)

// Similaridade do cosseno entre dois vetores (0 se tamanhos diferentes ou vetor nulo)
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

// Texto que representa o achado no espaço de embeddings (mesmo formato para achados e consultas)
function textoDoAchado(titulo, descricao) {
  return `search_document: ${String(titulo).trim()}. ${String(descricao).trim()}`;
}

module.exports = { cosseno, textoDoAchado };
