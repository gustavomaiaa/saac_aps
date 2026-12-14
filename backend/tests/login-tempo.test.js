// Auditoria final (B6): o login faz o mesmo trabalho de hash para e-mail inexistente e existente, para o tempo de
// resposta não revelar quais e-mails estão cadastrados.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const bcrypt = require('bcryptjs');

let usuario;
before(async () => { await h.iniciar(); ({ usuario } = await h.novoUsuario('Usuária Tempo')); });
after(() => h.encerrar());

async function loginComEspiao(email) {
  const original = bcrypt.compare;
  let chamadas = 0;
  bcrypt.compare = (...args) => { chamadas += 1; return original.apply(bcrypt, args); };
  try {
    const r = await h.req('POST', '/auth/login', { body: { email, senha: 'senha-errada-123' } });
    return { r, chamadas };
  } finally { bcrypt.compare = original; }
}

test('e-mail inexistente também executa a comparação de hash (mesmo trabalho do e-mail existente)', async () => {
  const existente = await loginComEspiao(usuario.email);
  const inexistente = await loginComEspiao('ninguem-aqui@teste.com');
  assert.strictEqual(existente.chamadas, 1);
  assert.strictEqual(inexistente.chamadas, 1, 'e-mail inexistente deve gastar o mesmo bcrypt.compare');
  // a resposta continua idêntica para os dois casos
  assert.strictEqual(existente.r.status, 401);
  assert.strictEqual(inexistente.r.status, 401);
  assert.deepStrictEqual(inexistente.r.corpo, existente.r.corpo);
});

test('login com e-mail inexistente nunca autentica, mesmo com a "senha" do hash falso', async () => {
  const r = await h.req('POST', '/auth/login', { body: { email: 'ninguem-aqui@teste.com', senha: 'senha-falsa-do-saac' } });
  assert.strictEqual(r.status, 401);
  assert.ok(!r.corpo.token);
});

test('login válido continua funcionando', async () => {
  const r = await h.req('POST', '/auth/login', { body: { email: usuario.email, senha: '123456' } });
  assert.strictEqual(r.status, 200);
  assert.ok(r.corpo.token);
});
