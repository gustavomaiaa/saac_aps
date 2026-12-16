// Vira HTTP 400; a mensagem é exibida ao cliente.
class ErroValidacao extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroValidacao';
    this.status = 400;
  }
}

// Violação de regra de negócio: vira HTTP 409.
class ErroRegra extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroRegra';
    this.status = 409;
  }
}

const erroDoCliente = (erro) => erro instanceof ErroValidacao || erro instanceof ErroRegra;

// Erro interno vai só para o log; o cliente recebe uma mensagem genérica.
function tratarErro(res, erro, contexto, mensagemInterna) {
  if (erroDoCliente(erro)) {
    return res.status(erro.status).json({ sucesso: false, erro: erro.message });
  }
  console.error(`${contexto}:`, erro);
  return res.status(500).json({ sucesso: false, erro: mensagemInterna });
}

// Encaminha erros de handlers async ao tratador global.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function rotaNaoEncontrada(req, res) {
  res.status(404).json({ sucesso: false, erro: 'Rota não encontrada.' });
}

// Não devolve stack trace nem caminhos de arquivo ao cliente.
// eslint-disable-next-line no-unused-vars
function tratadorGlobal(erro, req, res, next) {
  if (erroDoCliente(erro)) {
    return res.status(erro.status).json({ sucesso: false, erro: erro.message });
  }
  if (erro && erro.type === 'entity.parse.failed') {
    return res.status(400).json({ sucesso: false, erro: 'JSON inválido no corpo da requisição.' });
  }
  if (erro && erro.type === 'entity.too.large') {
    return res.status(413).json({ sucesso: false, erro: 'Corpo da requisição grande demais (máximo de 100 KB).' });
  }
  if (erro && erro.status >= 400 && erro.status < 500) {
    return res.status(erro.status).json({ sucesso: false, erro: 'Requisição inválida.' });
  }
  console.error('Erro não tratado:', erro);
  return res.status(500).json({ sucesso: false, erro: 'Erro interno do servidor.' });
}

module.exports = { ErroValidacao, ErroRegra, tratarErro, asyncHandler, rotaNaoEncontrada, tratadorGlobal };
