// Arnês da verificação no navegador: sobe o backend com banco TEMPORÁRIO, um Ollama FALSO e o frontend
// estático em portas próprias, e abre o Chromium com o playwright-core instalado FORA do projeto.
//   PLAYWRIGHT_DIR = pasta que contém node_modules/playwright-core
//   CHROMIUM_EXE   = (opcional) caminho do executável do Chromium
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const BACKEND = path.join(RAIZ, 'backend');
const FRONTEND = path.join(RAIZ, 'frontend');
const PORTA_API = 3999;
const PORTA_FRONT = 5599;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function servidorEstatico() {
  const servidor = http.createServer((req, res) => {
    const nome = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'login.html';
    const arquivo = path.resolve(FRONTEND, nome);
    if (!arquivo.startsWith(FRONTEND + path.sep) || !fs.existsSync(arquivo)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arquivo)] || 'application/octet-stream' });
    return res.end(fs.readFileSync(arquivo));
  });
  return new Promise((r) => servidor.listen(PORTA_FRONT, '127.0.0.1', () => r(servidor)));
}

async function esperarApi() {
  for (let i = 0; i < 100; i += 1) {
    try { if ((await fetch(`http://127.0.0.1:${PORTA_API}/api/health`)).ok) return; } catch (e) { /* subindo */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('A API de teste não subiu.');
}

async function subir({ seed = true } = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'saac-navegador-'));
  const ollama = await require(path.join(BACKEND, 'tests', 'fake-ollama.js')).criar();
  const env = {
    ...process.env, SAAC_DB_PATH: path.join(pasta, 'teste.db'), PORT: String(PORTA_API), OLLAMA_URL: ollama.url,
    JWT_SECRET: require('node:crypto').randomBytes(32).toString('hex'), CODIGO_CONVITE: 'convite-navegador',
    CORS_ORIGIN: `http://127.0.0.1:${PORTA_FRONT}`, IA_LIMITE_POR_MINUTO: '1000', IA_LIMITE_SEMELHANTES_POR_MINUTO: '1000',
  };
  const rodar = (script) => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [script], { cwd: BACKEND, env, stdio: 'ignore' });
    p.on('exit', (c) => (c === 0 ? resolve() : reject(new Error(`${script} saiu com ${c}`))));
  });
  if (seed) await rodar('seed.js');
  const api = spawn(process.execPath, ['server.js'], { cwd: BACKEND, env, stdio: ['ignore', 'ignore', 'inherit'] });
  const front = await servidorEstatico();
  await esperarApi();

  const dirPw = process.env.PLAYWRIGHT_DIR;
  if (!dirPw) throw new Error('Defina PLAYWRIGHT_DIR (pasta, fora do projeto, com node_modules/playwright-core).');
  const { chromium } = require(path.join(dirPw, 'node_modules', 'playwright-core'));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXE || undefined });

  const erros = [];
  async function pagina() {
    const contexto = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    // o frontend aponta para localhost:3000; redireciona para a API temporária
    await contexto.route('http://localhost:3000/**', (rota) => rota.continue({ url: rota.request().url().replace('localhost:3000', `127.0.0.1:${PORTA_API}`) }));
    const p = await contexto.newPage();
    p.on('pageerror', (e) => erros.push(`pageerror: ${e.message}`));
    // erros de console do navegador (respostas 4xx esperadas aparecem como "Failed to load resource" e são ignoradas)
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(`console: ${m.text()}`); });
    p.on('dialog', async (d) => { erros.push(`janela inesperada: ${d.message()}`); await d.dismiss(); });
    return p;
  }

  return {
    front: `http://127.0.0.1:${PORTA_FRONT}`, ollama, erros, pagina,
    async descer() {
      await browser.close();
      front.close();
      await new Promise((r) => { api.once('exit', r); api.kill(); });
      await ollama.fechar();
      fs.rmSync(pasta, { recursive: true, force: true });
    },
  };
}

module.exports = { subir };
