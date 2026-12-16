// Deve ser o primeiro require dos testes: define as variáveis de ambiente antes de o app carregar.
process.env.SAAC_DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'segredo_de_teste';
process.env.CODIGO_CONVITE = 'convite-de-teste';
// Os testes de limite reduzem estes valores explicitamente.
process.env.CADASTRO_LIMITE_POR_HORA = '100000';
process.env.IA_LIMITE_POR_MINUTO = '100000';
process.env.IA_LIMITE_SEMELHANTES_POR_MINUTO = '100000';
process.env.OLLAMA_TIMEOUT_MS = process.env.OLLAMA_TIMEOUT_MS || '2000';
// Porta sem servidor, para os testes não falarem com o Ollama real.
process.env.OLLAMA_URL = 'http://127.0.0.1:1';

const app = require('../server');
const db = require('../db');

let servidor;
let base;
let contador = 0;

async function iniciar() {
  await new Promise((resolve) => { servidor = app.listen(0, resolve); });
  base = `http://127.0.0.1:${servidor.address().port}/api`;
}

async function encerrar() {
  await new Promise((resolve) => servidor.close(resolve));
}

async function req(metodo, caminho, { token, body, headers: extras = {} } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extras };
  if (token) headers.Authorization = `Bearer ${token}`;
  const resposta = await fetch(`${base}${caminho}`, { method: metodo, headers, body: body ? JSON.stringify(body) : undefined });
  // ignoreBOM preserva o BOM do CSV, que os testes verificam.
  const texto = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await resposta.arrayBuffer());
  let corpo = null;
  try { corpo = JSON.parse(texto); } catch (e) { corpo = null; }
  return { status: resposta.status, corpo, texto, headers: resposta.headers };
}

async function novoUsuario(nome = 'Usuario Teste') {
  contador += 1;
  const r = await req('POST', '/auth/cadastro', {
    body: { nome, email: `u${contador}@teste.com`, senha: '123456', area: 'Compliance', codigo_convite: process.env.CODIGO_CONVITE },
  });
  return { token: r.corpo.token, usuario: r.corpo.usuario };
}

async function novoOrgao(token, nome = 'Secretaria de Teste', tipo = 'Secretaria') {
  const r = await req('POST', '/orgaos', { token, body: { nome, tipo } });
  return r.corpo.orgao;
}

async function novoAchado(token, orgaoId, extra = {}) {
  const r = await req('POST', '/achados', {
    token,
    body: { titulo: 'Achado de teste', descricao: 'Descricao do achado de teste', severidade: 'Alto', orgao_id: orgaoId, ...extra },
  });
  return r.corpo.achado;
}

const urlBase = () => base;

// Devolve a resposta inteira, para também testar bloqueios.
async function mudarStatus(token, id, status, extra = {}) {
  const { achado } = (await req('GET', `/achados/${id}`, { token })).corpo;
  const { titulo, descricao, severidade, orgao_id } = achado;
  return req('PUT', `/achados/${id}`, { token, body: { titulo, descricao, severidade, orgao_id, status, ...extra } });
}

module.exports = { urlBase, iniciar, encerrar, req, novoUsuario, novoOrgao, novoAchado, mudarStatus, db };
