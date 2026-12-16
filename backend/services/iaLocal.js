// Só aceita um Ollama local, para nenhum dado sair da máquina.
// A URL é conferida na inicialização (config.js) e de novo em cada chamada (ia.js).

const HOSTS_PERMITIDOS = ['localhost', '127.0.0.1', 'host.docker.internal'];
const URL_PADRAO = 'http://localhost:11434';

class ErroIALocal extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroIALocal';
  }
}

// "ollama" é o nome do serviço na rede do Compose; fora do container poderia ser outra máquina da rede.
function hostsPermitidos(env) {
  return env.SAAC_EM_DOCKER === '1' ? [...HOSTS_PERMITIDOS, 'ollama'] : HOSTS_PERMITIDOS;
}

function validarUrlOllama(valor, env = process.env) {
  const hosts = hostsPermitidos(env);
  const texto = valor === undefined || valor === null || String(valor).trim() === '' ? URL_PADRAO : String(valor).trim();
  const ajuda = `A IA do SAAC é 100% local: OLLAMA_URL só pode apontar para ${hosts.join(', ')} (ex.: ${URL_PADRAO}).`;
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
  if (!hosts.includes(url.hostname)) {
    throw new ErroIALocal(`OLLAMA_URL aponta para um servidor que não é local ("${url.hostname}"): recusado para que nenhum dado saia da máquina. ${ajuda}`);
  }
  return texto.replace(/\/+$/, '');
}

module.exports = { HOSTS_PERMITIDOS, URL_PADRAO, ErroIALocal, validarUrlOllama };
