// Sprint VI — item A: harness de avaliação (leave-one-out) determinístico, com servidor Ollama falso.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const fake = require('./fake-ollama');

// O ambiente precisa apontar para o servidor falso ANTES de carregar os módulos de IA
let ollama;
let ia; let avaliacao;
const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'ia', 'dataset_severidade.json'), 'utf8'));
const itens = dataset.itens;
const porTitulo = new Map(itens.map((i) => [i.titulo, i]));

// Embedding falso: um eixo por severidade + ruído pequeno por id → os vizinhos de cada item são sempre da mesma severidade
const EIXO = { 'Crítico': 0, 'Alto': 1, 'Médio': 2, 'Baixo': 3 };
function embedFalso(texto) {
  const titulo = (texto.match(/^search_document: (.*?)\. /) || [])[1];
  const item = porTitulo.get(titulo);
  const v = [0.02, 0.02, 0.02, 0.02, 0.02];
  v[EIXO[item.severidade]] = 1;
  v[4] = (item.id % 7) / 100;
  return v;
}

// Modelo falso: lê o título do último bloco <achado> do prompt. `erros` = ids que erra; `invalidos` = ids com saída quebrada.
const ORDEM = ['Crítico', 'Alto', 'Médio', 'Baixo'];
function modeloFalso({ errosLlm = [], errosHibrido = [], invalidos = [] }) {
  return (corpo) => {
    const titulo = corpo.prompt.split('<achado>').pop().match(/Título: (.*)/)[1];
    const item = porTitulo.get(titulo);
    const hibrido = corpo.prompt.includes('<exemplo');
    if (invalidos.includes(item.id)) return 'isto não é json';
    const erra = (hibrido ? errosHibrido : errosLlm).includes(item.id);
    // erro "para o lado": um nível abaixo (Baixo sobe um nível)
    const alvo = erra ? ORDEM[(ORDEM.indexOf(item.severidade) + 1) % 4] : item.severidade;
    return JSON.stringify({ severidade: alvo, justificativa: 'Justificativa curta.', confianca: 'alta' });
  };
}

before(async () => {
  ollama = await fake.criar();
  process.env.OLLAMA_URL = ollama.url;
  process.env.OLLAMA_TIMEOUT_MS = '3000';
  ollama.embedFn = embedFalso;
  ia = require('../services/ia');
  avaliacao = require('../services/avaliacaoIA');
});
after(async () => { await ollama.fechar(); });

const executar = (modelos, opcoes = {}) => avaliacao.avaliar({
  itens, modelos, embed: (t) => ia.embedding(t), gerar: (p, o) => ia.gerar(p, o), ...opcoes,
});

test('dataset: pelo menos 40 achados, balanceados entre as 4 severidades, com campos obrigatórios e ids únicos', () => {
  assert.ok(itens.length >= 40);
  const por = (s) => itens.filter((i) => i.severidade === s).length;
  for (const s of ORDEM) assert.ok(por(s) >= 10, `poucos itens ${s}`);
  assert.strictEqual(new Set(itens.map((i) => i.id)).size, itens.length);
  assert.strictEqual(new Set(itens.map((i) => i.titulo)).size, itens.length);
  for (const i of itens) {
    assert.ok(ORDEM.includes(i.severidade));
    assert.ok(i.titulo.length >= 10 && i.descricao.length >= 40, `item ${i.id} curto demais`);
  }
});

test('avaliação: kNN, LLM e híbrido com métricas conhecidas (acurácia, matriz, erro ordinal, inválidas, tempo)', async () => {
  ollama.respostaFn = modeloFalso({ errosLlm: [1, 13, 25, 37, 38, 40], errosHibrido: [13], invalidos: [26, 27, 28, 29] });
  const r = await executar(['modelo-a']);
  // kNN: os vizinhos têm sempre a mesma severidade → 100%
  assert.strictEqual(r.knn.acuracia, 100);
  assert.strictEqual(r.knn.erro_ordinal_medio, 0);
  assert.strictEqual(r.itens, itens.length);
  // LLM sozinho: 6 erros de 1 nível + 4 saídas inválidas (item 25 estava na lista de erros mas 26-29 são inválidos)
  const llm = r.modelos['modelo-a'].llm;
  assert.strictEqual(llm.saidas_invalidas, 4);
  assert.strictEqual(llm.acertos, 48 - 6 - 4);
  assert.strictEqual(llm.acuracia, Number(((38 / 48) * 100).toFixed(1)));
  assert.strictEqual(llm.taxa_invalida, Number(((4 / 48) * 100).toFixed(1)));
  // erros: 1→Alto, 13→Médio, 25→Baixo (distância 1 cada) e 37, 38, 40 (Baixo→Crítico: distância 3 cada) entre as 44 saídas válidas
  assert.strictEqual(llm.erro_ordinal_medio, Number(((1 + 1 + 1 + 3 + 3 + 3) / 44).toFixed(3)));
  assert.strictEqual(llm.matriz_confusao['Crítico']['Alto'], 1); // item 1
  assert.strictEqual(llm.matriz_confusao['Médio']['inválida'], 4);
  assert.strictEqual(llm.matriz_confusao['Baixo']['Crítico'], 3); // 37, 38 e 40: o erro de "Baixo" volta ao topo da lista
  // híbrido: só erra o item 13 (+ 4 inválidos)
  const hib = r.modelos['modelo-a'].hibrido;
  assert.strictEqual(hib.acertos, 48 - 1 - 4);
  assert.ok(hib.acuracia > llm.acuracia);
  assert.strictEqual(hib.concordancia.concordam, 43);
  assert.strictEqual(hib.concordancia.divergem, 1);
  assert.strictEqual(hib.concordancia.acuracia_quando_concordam, 100);
  assert.strictEqual(hib.concordancia.acuracia_quando_divergem, 0);
  assert.strictEqual(typeof hib.tempo_medio_ms, 'number');
  assert.deepStrictEqual(r.escolhido.modelo, 'modelo-a');
  // matriz: cada linha soma o total real
  for (const s of ORDEM) {
    const total = Object.values(llm.matriz_confusao[s]).reduce((a, b) => a + b, 0);
    assert.strictEqual(total, r.por_severidade[s]);
  }
});

test('avaliação: escolhe o modelo de maior acurácia no modo configurado (llm por padrão); empate decide pelo menor tempo', async () => {
  ollama.respostaFn = (corpo) => modeloFalso({
    errosLlm: corpo.model === 'ruim' ? [1, 2, 3] : [], errosHibrido: corpo.model === 'ruim' ? [1, 2, 3] : [],
  })(corpo);
  const r = await executar(['ruim', 'bom'], { modos: ['llm', 'hibrido'] });
  assert.ok(r.modelos.bom.hibrido.acuracia > r.modelos.ruim.hibrido.acuracia);
  assert.deepStrictEqual([r.escolhido.modelo, r.escolhido.modo], ['bom', 'llm']); // padrão: LLM puro
  assert.match(r.escolhido.criterio, /LLM puro/);
  assert.strictEqual(r.knn, null); // o modo kNN não foi pedido
  const so = await executar(['bom'], { modos: ['hibrido'] });
  assert.strictEqual(so.escolhido, null); // o modo configurado (llm) não foi avaliado
  assert.strictEqual(so.modelos.bom.llm, undefined);

  // o modo configurado muda a escolha quando os modelos se comportam diferente em cada modo
  const m = { a: { llm: { acuracia: 90, tempo_medio_ms: 1000 }, hibrido: { acuracia: 50, tempo_medio_ms: 1000 } }, b: { llm: { acuracia: 80, tempo_medio_ms: 1000 }, hibrido: { acuracia: 70, tempo_medio_ms: 1000 } } };
  assert.strictEqual(avaliacao.escolherModelo(m).modelo, 'a');
  assert.strictEqual(avaliacao.escolherModelo(m, 'llm').modelo, 'a');
  const hib = avaliacao.escolherModelo(m, 'hibrido');
  assert.deepStrictEqual([hib.modelo, hib.modo], ['b', 'hibrido']);
  assert.match(hib.criterio, /modo híbrido/);
  process.env.IA_MODO_SEVERIDADE = 'hibrido';
  try { assert.strictEqual(avaliacao.escolherModelo(m).modelo, 'b'); } finally { delete process.env.IA_MODO_SEVERIDADE; }

  const empate = avaliacao.escolherModelo({ a: { llm: { acuracia: 90, tempo_medio_ms: 5000 } }, b: { llm: { acuracia: 90, tempo_medio_ms: 2000 } } });
  assert.strictEqual(empate.modelo, 'b');
  assert.strictEqual(avaliacao.escolherModelo({}), null);
});

test('avaliação: falha do Ollama em um item conta como saída inválida e não derruba a avaliação', async () => {
  ollama.respostaFn = (corpo) => {
    if (corpo.prompt.includes('Pagamento por obra não executada')) throw new Error('falha simulada');
    return modeloFalso({})(corpo);
  };
  const r = await executar(['modelo-a'], { modos: ['llm'] });
  assert.strictEqual(r.modelos['modelo-a'].llm.saidas_invalidas, 1);
  assert.strictEqual(r.modelos['modelo-a'].llm.acertos, 47);
});

test('relatório Markdown: tabela-resumo, modelo escolhido, confiança do híbrido e matrizes de confusão', async () => {
  ollama.respostaFn = modeloFalso({ errosLlm: [1], errosHibrido: [] });
  const r = await executar(['modelo-a']);
  const md = avaliacao.renderizarMarkdown(r, { maquina: 'Teste, 16 GB', embedding: 'nomic-embed-text' });
  assert.match(md, /^# Avaliação do classificador de severidade/);
  assert.match(md, /\| `modelo-a` \| Híbrido \(LLM \+ kNN\) \| 100% \|/);
  assert.match(md, /\| — \(sem LLM\) \| kNN apenas \| 100% \|/);
  assert.match(md, /## Modelo escolhido\s+\*\*`modelo-a`\*\*/);
  assert.match(md, /Acurácia quando \*\*concordam\*\*/);
  assert.match(md, /\| real \\ previsto \| Crítico \| Alto \| Médio \| Baixo \| inválida \|/);
  assert.match(md, /Teste, 16 GB/);
});

test('npm run ia:avaliar: o script manual grava AVALIACAO.md e avaliacao.json (contra o servidor falso)', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'saac_aval_'));
  ollama.respostaFn = modeloFalso({});
  try {
    // assíncrono: o servidor falso roda neste mesmo processo e precisa continuar respondendo enquanto o script roda
    const r = await new Promise((resolve) => {
      const filho = spawn(process.execPath, [path.join(__dirname, '..', 'avaliar-ia.js'), '--modelos', 'modelo-a', '--limite', '8',
        '--saida-md', path.join(pasta, 'A.md'), '--saida-json', path.join(pasta, 'a.json')], { env: { ...process.env, OLLAMA_URL: ollama.url } });
      let stdout = ''; let stderr = '';
      filho.stdout.on('data', (d) => { stdout += d; });
      filho.stderr.on('data', (d) => { stderr += d; });
      filho.on('close', (status) => resolve({ status, stdout, stderr }));
    });
    assert.strictEqual(r.status, 0, r.stderr + r.stdout);
    const json = JSON.parse(fs.readFileSync(path.join(pasta, 'a.json'), 'utf8'));
    assert.strictEqual(json.itens, 8);
    assert.strictEqual(json.modelos['modelo-a'].hibrido.itens, 8);
    assert.match(fs.readFileSync(path.join(pasta, 'A.md'), 'utf8'), /modelo-a/);
    assert.match(r.stdout, /somente local/);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});
