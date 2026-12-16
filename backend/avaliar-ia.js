// Benchmark manual contra o Ollama real; grava docs/ia/AVALIACAO.md e docs/ia/avaliacao.json.
// Opções: --modelos a,b  --modos knn,llm,hibrido  --limite N
require('dotenv').config();
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ia = require('./services/ia');
const avaliacao = require('./services/avaliacaoIA');

function argumento(nome, padrao) {
  const i = process.argv.indexOf(`--${nome}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}

async function principal() {
  const raiz = path.join(__dirname, '..', 'docs', 'ia');
  const dataset = JSON.parse(fs.readFileSync(argumento('dataset', path.join(raiz, 'dataset_severidade.json')), 'utf8'));
  let itens = dataset.itens;
  const limite = Number(argumento('limite', 0));
  if (limite > 0) { // amostra balanceada: os primeiros N/4 de cada severidade
    const porNivel = Math.max(1, Math.floor(limite / 4));
    itens = ['Crítico', 'Alto', 'Médio', 'Baixo'].flatMap((s) => itens.filter((i) => i.severidade === s).slice(0, porNivel));
  }
  const modelos = argumento('modelos', ia.configuracao().modelo).split(',').map((m) => m.trim()).filter(Boolean);
  const modos = argumento('modos', 'knn,llm,hibrido').split(',').map((m) => m.trim());
  console.log(`Avaliando ${itens.length} achados · modelos: ${modelos.join(', ')} · modos: ${modos.join(', ')}`);
  console.log(`Ollama: ${ia.configuracao().url} (somente local)`);

  let ultimo = '';
  const resultado = await avaliacao.avaliar({
    itens, modelos, modos,
    embed: (texto) => ia.embedding(texto),
    gerar: (prompt, opcoes) => ia.gerar(prompt, opcoes),
    aoProgresso: ({ fase, atual, total }) => {
      const linha = `  ${fase}: ${atual}/${total}`;
      if (linha !== ultimo && (atual === total || atual % 8 === 0 || atual === 1)) { console.log(linha); ultimo = linha; }
    },
  });
  resultado.amostra = limite > 0 ? `${itens.length} itens (amostra balanceada)` : 'dataset completo';

  const cpu = os.cpus()[0] ? os.cpus()[0].model.trim() : 'CPU';
  const maquina = `${cpu}, ${Math.round(os.totalmem() / 1024 ** 3)} GB de RAM, ${os.platform()}`;
  resultado.maquina = maquina;
  const alvoJson = argumento('saida-json', path.join(raiz, 'avaliacao.json'));
  const alvoMd = argumento('saida-md', path.join(raiz, 'AVALIACAO.md'));
  fs.writeFileSync(alvoJson, `${JSON.stringify(resultado, null, 2)}\n`);
  fs.writeFileSync(alvoMd, avaliacao.renderizarMarkdown(resultado, { maquina, embedding: ia.modeloEmbedding() }));
  console.log(`\n✅ Resultado gravado em ${alvoMd} e ${alvoJson}`);
  if (resultado.escolhido) console.log(`   Modelo escolhido: ${resultado.escolhido.modelo}`);
}

principal().catch((erro) => { console.error(`❌ Avaliação interrompida: ${erro.message}`); process.exit(1); });
