// services/iaLocal.js — trava de "IA 100% local": o SAAC só fala com um Ollama que roda na própria máquina
// (ou no host, a partir de um container). Qualquer outro endereço em OLLAMA_URL é recusado — na inicialização
// do servidor (config.js) e novamente em cada chamada (services/ia.js), para que nenhum dado saia da máquina.

const HOSTS_PERMITIDOS = ['localhost', '127.0.0.1', 'host.docker.internal'];
const URL_PADRAO = 'http://localhost:11434';

class ErroIALocal extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroIALocal';
  }
}

// Devolve a URL normalizada (sem barra final) ou lança ErroIALocal com uma mensagem clara.
function validarUrlOllama(valor) {
  const texto = valor === undefined || valor === null || String(valor).trim() === '' ? URL_PADRAO : String(valor).trim();
  const ajuda = `A IA do SAAC é 100% local: OLLAMA_URL só pode apontar para ${HOSTS_PERMITIDOS.join(', ')} (ex.: ${URL_PADRAO}).`;
  let url;
  try {
    url = new URL(texto);
  } catch (e) {
    throw new ErroIALocal(`OLLAMA_URL inválida ("${texto}"). ${ajuda}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ErroIALocal(`OLLAMA_URL deve usar http ou https ("${texto}"). ${ajuda}`);
  }
  if (url.username || url.password) {
    throw new ErroIALocal(`OLLAMA_URL não pode conter usuário e senha. ${ajuda}`);
  }
  if (!HOSTS_PERMITIDOS.includes(url.hostname)) {
    throw new ErroIALocal(`OLLAMA_URL aponta para um servidor que não é local ("${url.hostname}"): recusado para que nenhum dado saia da máquina. ${ajuda}`);
  }
  return texto.replace(/\/+$/, '');
}

module.exports = { HOSTS_PERMITIDOS, URL_PADRAO, ErroIALocal, validarUrlOllama };
