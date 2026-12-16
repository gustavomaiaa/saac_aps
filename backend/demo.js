// Usa um demo.db separado; o saac.db não é tocado.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const arquivo = process.env.SAAC_DEMO_DB || path.join(__dirname, 'demo.db');
const servir = process.argv.includes('--servir');
const env = { ...process.env, SAAC_DB_PATH: arquivo };
const rodar = (script) => spawnSync(process.execPath, [path.join(__dirname, script)], { env, stdio: 'inherit' }).status ?? 1;

if (!servir) {
  try {
    ['', '-journal', '-wal', '-shm'].forEach((sufixo) => fs.rmSync(arquivo + sufixo, { force: true }));
  } catch (erro) {
    console.error(`Não foi possível apagar ${arquivo} (${erro.code}). Pare o servidor que está usando o banco e tente de novo.`);
    process.exit(1);
  }
}

if (!servir || !fs.existsSync(arquivo)) {
  const codigo = rodar('seed.js');
  if (codigo !== 0) process.exit(codigo);
  console.log(`✅ Banco de demonstração pronto: ${arquivo}`);
}

if (servir) process.exit(rodar('server.js'));
console.log('   Para iniciar o backend com ele: npm run demo:start');
