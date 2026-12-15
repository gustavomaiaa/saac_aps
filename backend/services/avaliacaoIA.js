// services/avaliacaoIA.js — avaliação MEDIDA do classificador de severidade (leave-one-out sobre o dataset).
// Modos: "knn" (só vizinhos), "llm" (só modelo + critérios) e "hibrido" (modelo + vizinhos como exemplos).
// Não toca no banco: recebe `embed` e `gerar` por parâmetro (o script manual usa o Ollama real; os testes, um falso).
const { SEVERIDADES } = require('./dominio');
const { textoDoAchado } = require('./vetores');
const c = require('./classificador');

const ROTULOS = ['Crítico', 'Alto', 'Médio', 'Baixo'];
const arredondar = (n, casas = 1) => (n === null || !Number.isFinite(n) ? null : Number(n.toFixed(casas)));
const media = (lista) => (lista.length ? lista.reduce((a, b) => a + b, 0) / lista.length : null);

// Matriz de confusão: linhas = severidade real, colunas = prevista (+ "inválida" quando a saída do modelo foi rejeitada)
function matrizVazia() {
  return Object.fromEntries(ROTULOS.map((r) => [r, { ...Object.fromEntries(ROTULOS.map((p) => [p, 0])), 'inválida': 0 }]));
}

function resumir(previsoes, rotuloModo) {
  const matriz = matrizVazia();
  const validas = previsoes.filter((p) => p.previsto !== null);
  previsoes.forEach((p) => { matriz[p.real][p.previsto === null ? 'inválida' : p.previsto] += 1; });
  const acertos = previsoes.filter((p) => p.previsto === p.real).length;
  const resumo = {
    modo: rotuloModo,
    itens: previsoes.length,
    acertos,
    acuracia: arredondar((acertos / previsoes.length) * 100, 1),
    erro_ordinal_medio: arredondar(media(validas.map((p) => c.distanciaOrdinal(p.real, p.previsto))), 3),
    tempo_medio_ms: Math.round(media(previsoes.map((p) => p.tempo_ms)) || 0),
    saidas_invalidas: previsoes.length - validas.length,
    taxa_invalida: arredondar(((previsoes.length - validas.length) / previsoes.length) * 100, 1),
    matriz_confusao: matriz,
    recall_por_severidade: Object.fromEntries(ROTULOS.map((r) => {
      const reais = previsoes.filter((p) => p.real === r);
      return [r, reais.length ? arredondar((reais.filter((p) => p.previsto === r).length / reais.length) * 100, 1) : null];
    })),
  };
  if (rotuloModo === 'hibrido') {
    const comKnn = previsoes.filter((p) => p.knn);
    const concordam = comKnn.filter((p) => p.previsto !== null && p.previsto === p.knn);
    const divergem = comKnn.filter((p) => p.previsto !== null && p.previsto !== p.knn);
    const taxa = (lista) => (lista.length ? arredondar((lista.filter((p) => p.previsto === p.real).length / lista.length) * 100, 1) : null);
    resumo.concordancia = {
      concordam: concordam.length, divergem: divergem.length,
      taxa_concordancia: comKnn.length ? arredondar((concordam.length / comKnn.length) * 100, 1) : null,
      acuracia_quando_concordam: taxa(concordam), acuracia_quando_divergem: taxa(divergem),
    };
  }
  return resumo;
}

// Modelo escolhido: maior acurácia no modo de severidade configurado (IA_MODO_SEVERIDADE; padrão "llm");
// empate → menor tempo médio (depois, ordem alfabética)
function escolherModelo(modelos, modo = c.modoSeveridade()) {
  const nomes = Object.keys(modelos).filter((m) => modelos[m][modo]);
  if (!nomes.length) return null;
  nomes.sort((a, b) => modelos[b][modo].acuracia - modelos[a][modo].acuracia
    || modelos[a][modo].tempo_medio_ms - modelos[b][modo].tempo_medio_ms || a.localeCompare(b));
  return { modelo: nomes[0], modo, criterio: `maior acurácia no modo ${modo === 'hibrido' ? 'híbrido' : 'LLM puro'}; empate decidido pelo menor tempo médio` };
}

// itens: [{ id, titulo, descricao, severidade }]. Devolve o resultado completo (também serializado em avaliacao.json).
async function avaliar({ itens, modelos, modos = ['knn', 'llm', 'hibrido'], embed, gerar, k = c.K_VIZINHOS, aoProgresso = () => {} }) {
  if (!Array.isArray(itens) || itens.length < 2) throw new Error('O dataset precisa de pelo menos 2 itens.');
  const inicio = Date.now();

  // 1) embeddings uma vez só (não dependem do modelo generativo)
  const corpus = [];
  for (const [i, item] of itens.entries()) {
    const e = await embed(textoDoAchado(item.titulo, item.descricao));
    corpus.push({ ...item, vetor: e.vetor, embedding_ms: e.tempo_ms });
    aoProgresso({ fase: 'embedding', atual: i + 1, total: itens.length });
  }
  // 2) vizinhos leave-one-out e voto ponderado
  const vizinhosDe = new Map(corpus.map((item) => [item.id, c.vizinhosMaisProximos(item.vetor, corpus, { k, excluirId: item.id })]));
  const votoDe = new Map(corpus.map((item) => [item.id, c.votoPonderado(vizinhosDe.get(item.id))]));

  const resultado = {
    gerado_em: new Date().toISOString(), k, itens: itens.length,
    por_severidade: Object.fromEntries(ROTULOS.map((r) => [r, itens.filter((i) => i.severidade === r).length])),
    knn: null, modelos: {}, previsoes: {},
  };

  if (modos.includes('knn')) {
    resultado.knn = resumir(corpus.map((item) => ({
      id: item.id, real: item.severidade, previsto: votoDe.get(item.id) ? votoDe.get(item.id).severidade : null,
      knn: null, tempo_ms: item.embedding_ms,
    })), 'knn');
  }

  // 3) modos com LLM, por modelo
  for (const modelo of modelos) {
    resultado.modelos[modelo] = {};
    resultado.previsoes[modelo] = {};
    for (const modo of modos.filter((m) => m !== 'knn')) {
      const previsoes = [];
      for (const [i, item] of corpus.entries()) {
        const vizinhos = modo === 'hibrido' ? vizinhosDe.get(item.id) : [];
        const voto = votoDe.get(item.id);
        let previsto = null;
        let tempo = 0;
        try {
          const r = await gerar(c.promptClassificacao(item.titulo, item.descricao, vizinhos),
            { modelo, temperature: 0.1, num_predict: 250, schema: c.SCHEMA_SEVERIDADE });
          tempo = r.tempo_ms;
          const saida = c.interpretarSaida(r.texto, `${item.titulo} ${item.descricao}`);
          previsto = saida ? saida.severidade : null;
        } catch (erro) {
          previsto = null; // falha do modelo conta como saída inválida (não derruba a avaliação inteira)
        }
        previsoes.push({
          id: item.id, real: item.severidade, previsto, knn: modo === 'hibrido' && voto ? voto.severidade : null,
          tempo_ms: tempo + (modo === 'hibrido' ? item.embedding_ms : 0),
        });
        aoProgresso({ fase: `${modelo} / ${modo}`, atual: i + 1, total: corpus.length });
      }
      resultado.modelos[modelo][modo] = resumir(previsoes, modo);
      resultado.previsoes[modelo][modo] = previsoes.map(({ id, real, previsto, knn }) => ({ id, real, previsto, knn }));
    }
  }
  resultado.escolhido = escolherModelo(resultado.modelos);
  resultado.duracao_s = Math.round((Date.now() - inicio) / 1000);
  return resultado;
}

// --- Relatório em Markdown (docs/ia/AVALIACAO.md) ---
const pct = (n) => (n === null || n === undefined ? '—' : `${String(n).replace('.', ',')}%`);
const dec = (n) => (n === null || n === undefined ? '—' : String(n).replace('.', ','));
const seg = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
const NOME_MODO = { knn: 'kNN apenas', llm: 'LLM apenas', hibrido: 'Híbrido (LLM + kNN)' };

function tabelaMatriz(resumo) {
  const cols = [...ROTULOS, 'inválida'];
  return [
    `| real \\ previsto | ${cols.join(' | ')} |`,
    `|---|${cols.map(() => '---:').join('|')}|`,
    ...ROTULOS.map((r) => `| **${r}** | ${cols.map((p) => resumo.matriz_confusao[r][p]).join(' | ')} |`),
  ].join('\n');
}

function renderizarMarkdown(r, { maquina = '', embedding = '' } = {}) {
  const linhas = [];
  linhas.push('# Avaliação do classificador de severidade', '');
  linhas.push('> Gerado por `npm run ia:avaliar` (leave-one-out sobre [dataset_severidade.json](dataset_severidade.json)). Não edite à mão.', '');
  linhas.push(`- **Data:** ${r.gerado_em.slice(0, 16).replace('T', ' ')} UTC · **Itens:** ${r.itens} (${ROTULOS.map((s) => `${r.por_severidade[s]} ${s}`).join(', ')})`);
  linhas.push(`- **Vizinhos (k):** ${r.k} · **Duração:** ${r.duracao_s} s${embedding ? ` · **Embeddings:** ${embedding}` : ''}${maquina ? ` · **Máquina:** ${maquina}` : ''}`);
  linhas.push('- **Método:** cada achado é classificado sem enxergar a si mesmo (leave-one-out). No modo híbrido o modelo recebe os critérios e os k vizinhos como exemplos; a severidade final é a do modelo.', '');

  linhas.push('## Resumo', '');
  linhas.push('| Modelo | Modo | Acurácia | Erro ordinal médio | Tempo médio | Saídas inválidas |', '|---|---|---:|---:|---:|---:|');
  if (r.knn) linhas.push(`| — (sem LLM) | ${NOME_MODO.knn} | ${pct(r.knn.acuracia)} | ${dec(r.knn.erro_ordinal_medio)} | ${seg(r.knn.tempo_medio_ms)} | — |`);
  for (const [modelo, modos] of Object.entries(r.modelos)) {
    for (const modo of ['llm', 'hibrido']) {
      const m = modos[modo];
      if (m) linhas.push(`| \`${modelo}\` | ${NOME_MODO[modo]} | ${pct(m.acuracia)} | ${dec(m.erro_ordinal_medio)} | ${seg(m.tempo_medio_ms)} | ${pct(m.taxa_invalida)} (${m.saidas_invalidas}) |`);
    }
  }
  linhas.push('', '*Erro ordinal: distância média entre a severidade prevista e a real na escala Baixo < Médio < Alto < Crítico (0 = acerto; 3 = erro máximo). Tempo do híbrido inclui o embedding da consulta.*', '');

  if (r.escolhido) {
    linhas.push('## Modelo escolhido', '', `**\`${r.escolhido.modelo}\`** — ${r.escolhido.criterio}.`, '');
  }
  for (const [modelo, modos] of Object.entries(r.modelos)) {
    const h = modos.hibrido;
    if (h && h.concordancia) {
      const cc = h.concordancia;
      linhas.push(`### Confiança do híbrido — \`${modelo}\``, '',
        `- Modelo e vizinhos concordaram em ${pct(cc.taxa_concordancia)} dos itens (${cc.concordam} de ${cc.concordam + cc.divergem}).`,
        `- Acurácia quando **concordam** (confiança alta): ${pct(cc.acuracia_quando_concordam)}.`,
        `- Acurácia quando **divergem** (confiança baixa, com alerta): ${pct(cc.acuracia_quando_divergem)}.`, '');
    }
  }
  const secoes = [];
  if (r.knn) secoes.push([NOME_MODO.knn, r.knn]);
  for (const [modelo, modos] of Object.entries(r.modelos)) {
    for (const modo of ['llm', 'hibrido']) if (modos[modo]) secoes.push([`${NOME_MODO[modo]} — \`${modelo}\``, modos[modo]]);
  }
  linhas.push('## Matrizes de confusão', '');
  secoes.forEach(([titulo, resumo]) => {
    linhas.push(`### ${titulo}`, '', tabelaMatriz(resumo), '',
      `Acerto por severidade: ${ROTULOS.map((s) => `${s} ${pct(resumo.recall_por_severidade[s])}`).join(' · ')}`, '');
  });
  linhas.push('## Limitações', '',
    '- O dataset é pequeno e fictício; os números orientam a escolha do modelo, não prometem o desempenho em dados reais.',
    '- O leave-one-out usa apenas os outros achados do dataset como vizinhos; no sistema real a base de vizinhos cresce com o uso.',
    '- Modelos pequenos podem variar entre execuções; a temperatura é baixa (0,1), mas não zero.', '');
  return linhas.join('\n');
}

module.exports = { avaliar, resumir, escolherModelo, renderizarMarkdown, ROTULOS, SEVERIDADES };
