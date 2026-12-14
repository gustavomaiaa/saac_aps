// Auditoria final (B3): as dependências com avisos de segurança conhecidos precisam estar nas versões corrigidas.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const comparar = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
// versão mínima corrigida de cada aviso: body-parser GHSA-27r3-jxmh-p828 (1.20.9) e qs GHSA-6pq8-jhm2-2vcw (6.16.2)
const MINIMAS = { 'body-parser': '1.20.9', qs: '6.16.2' };

test('body-parser e qs instalados estão em versões sem os avisos conhecidos', () => {
  for (const [nome, minima] of Object.entries(MINIMAS)) {
    const versao = require(`${nome}/package.json`).version;
    assert.ok(comparar(versao, minima) >= 0, `${nome} ${versao} é anterior à versão corrigida ${minima}`);
  }
});

test('package-lock.json trava body-parser e qs em versões corrigidas', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package-lock.json'), 'utf8'));
  for (const [nome, minima] of Object.entries(MINIMAS)) {
    const versao = lock.packages[`node_modules/${nome}`].version;
    assert.ok(comparar(versao, minima) >= 0, `lock: ${nome} ${versao} é anterior a ${minima}`);
  }
});
