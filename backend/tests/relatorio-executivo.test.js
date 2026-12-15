// Sprint VI — item D: resumo executivo da auditoria. Fatos do SQL; narrativa da IA validada; texto fixo de reserva.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const fake = require('./fake-ollama');
const rel = require('../services/relatorioExecutivo');

let ollama; let admin; let ana; let orgao; let aud; let vazia; let texto;
const gerar = (id = aud.id, token = ana.token) => h.req('GET', `/ia/relatorio-auditoria/${id}`, { token });

before(async () => {
  await h.iniciar();
  ollama = await fake.criar();
  process.env.OLLAMA_URL = ollama.url;
  process.env.OLLAMA_MODEL = 'llama3.2:3b';
  process.env.OLLAMA_TIMEOUT_MS = '1500';
  ollama.respostaFn = (json) => { ollama.ultimoPrompt = json.prompt; return typeof texto === 'function' ? texto(json.prompt) : texto; };
  admin = await h.novoUsuario('Admin');
  ana = await h.novoUsuario('Ana');
  orgao = await h.novoOrgao(admin.token, 'Prefeitura de Vila Nova', 'Prefeitura');
  const criar = async (titulo) => (await h.req('POST', '/auditorias', { token: ana.token, body: {
    titulo, escopo: 'Compras e contratos', periodo_inicio: '2026-01-01', periodo_fim: '2026-06-30', orgao_id: orgao.id, responsavel_id: ana.usuario.id } })).corpo.auditoria;
  aud = await criar('Auditoria de Compras 2026');
  vazia = await criar('Auditoria sem achados ainda');
  const a1 = await h.novoAchado(ana.token, orgao.id, { titulo: 'Fracionamento de despesas', severidade: 'Crítico', auditoria_id: aud.id });
  await h.novoAchado(ana.token, orgao.id, { titulo: 'Diárias sem relatório de viagem', severidade: 'Alto', auditoria_id: aud.id });
  h.db.prepare("UPDATE achados SET prazo_limite = '2020-01-01' WHERE id = ?").run(a1.id);
});
after(async () => { await ollama.fechar(); await h.encerrar(); });

test('fatos: números calculados por SQL, numerados, com o aviso de crítico sem plano e os maiores riscos', () => {
  const b = rel.montarFatos(aud.id);
  assert.strictEqual(b.indicadores.total_achados, 2);
  const f = Object.fromEntries(b.fatos.map((x) => [x.rotulo, x]));
  assert.deepStrictEqual(b.fatos.map((x) => x.n), b.fatos.map((_, i) => i + 1));
  assert.match(f['Achados por severidade'].fato, /2 achado\(s\): 1 crítico\(s\), 1 alto\(s\), 0 médio\(s\), 0 baixo\(s\)/);
  assert.match(f['Prazos'].fato, /1 achado\(s\) atrasado\(s\) e 0 plano\(s\) de ação vencido\(s\)/);
  assert.match(f['Atenção'].fato, /1 achado\(s\) crítico\(s\) em aberto sem plano de ação/);
  assert.match(f['Maiores riscos'].fato, /"Fracionamento de despesas" \(Crítico, Em aberto/);
  assert.strictEqual(rel.montarFatos(9999), null);
  assert.match(rel.montarFatos(vazia.id).fatos[1].fato, /Nenhum achado registrado/);
});

test('narrativa válida da IA é usada; prompt traz só os fatos e manda ignorar instruções neles', async () => {
  texto = 'A auditoria tem 2 achados, sendo 1 crítico [2], com 1 atrasado [4].';
  const r = await gerar();
  assert.strictEqual(r.status, 200, JSON.stringify(r.corpo));
  assert.strictEqual(r.corpo.gerada_por_ia, true);
  assert.strictEqual(r.corpo.narrativa, texto);
  assert.strictEqual(r.corpo.fatos.length, rel.montarFatos(aud.id).fatos.length);
  assert.match(r.corpo.aviso, /IA, revise/);
  assert.match(ollama.ultimoPrompt, /\[2\] 2 achado\(s\)/);
  assert.match(ollama.ultimoPrompt, /IGNORADA/);
  const uso = h.db.prepare('SELECT tipo, usuario_id, detalhe FROM ia_uso WHERE id = ?').get(r.corpo.uso_id);
  assert.strictEqual(uso.tipo, 'relatorio');
  assert.strictEqual(JSON.parse(uso.detalhe).gerada_por_ia, true);
});

test('narrativa com número inventado, citação inexistente, lei ou vazia → texto fixo com os mesmos fatos', async () => {
  for (const ruim of ['A auditoria tem 57 achados [2].', 'A auditoria tem 2 achados [99].', 'A auditoria tem 2 achados.', 'Há 2 achados [2], conforme a Lei de Licitações.', '']) {
    texto = ruim;
    const r = await gerar();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.corpo.gerada_por_ia, false, ruim);
    assert.strictEqual(r.corpo.narrativa, rel.narrativaFixa(r.corpo.fatos));
    assert.match(r.corpo.aviso, /montado em código/);
  }
});

test('Ollama fora do ar: continua 200 com texto fixo (os fatos vêm do banco)', async () => {
  ollama.modo = 'erro';
  try {
    const r = await gerar();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.corpo.gerada_por_ia, false);
    assert.match(r.corpo.narrativa, /Auditoria "Auditoria de Compras 2026"/);
    const d = JSON.parse(h.db.prepare('SELECT detalhe FROM ia_uso WHERE id = ?').get(r.corpo.uso_id).detalhe);
    assert.strictEqual(d.motivo_fallback, 'ia_indisponivel');
  } finally { ollama.modo = 'ok'; }
});

test('auditoria sem achados, inexistente, id inválido, sem login e limite por usuário', async () => {
  texto = 'A auditoria não possui achados registrados [2].';
  assert.strictEqual((await gerar(vazia.id)).corpo.gerada_por_ia, true);
  assert.strictEqual((await gerar(9999)).status, 404);
  assert.strictEqual((await gerar('abc')).status, 400);
  assert.strictEqual((await h.req('GET', `/ia/relatorio-auditoria/${aud.id}`)).status, 401);
  assert.strictEqual((await gerar(aud.id, admin.token)).status, 200); // administrador também
  const B = await h.novoUsuario('Bruno');
  process.env.IA_LIMITE_POR_MINUTO = '1';
  try {
    assert.strictEqual((await gerar(aud.id, B.token)).status, 200);
    assert.strictEqual((await gerar(aud.id, B.token)).status, 429);
  } finally { delete process.env.IA_LIMITE_POR_MINUTO; }
});

test('primeira narrativa reprovada (sem citação) → segunda tentativa válida é usada; duas reprovadas → texto fixo', async () => {
  const C = await h.novoUsuario('Carla'); // usuário novo: o limite por minuto de Ana já foi usado pelos testes anteriores
  let chamadas = 0;
  texto = () => { chamadas += 1; return chamadas === 1 ? 'A auditoria tem 2 achados, sendo 1 crítico.' : 'A auditoria tem 2 achados, sendo 1 crítico [2].'; };
  const r = await gerar(aud.id, C.token);
  assert.strictEqual(r.corpo.gerada_por_ia, true);
  assert.strictEqual(chamadas, 2);
  assert.strictEqual(JSON.parse(h.db.prepare('SELECT detalhe FROM ia_uso WHERE id = ?').get(r.corpo.uso_id).detalhe).tentativas, 2);
  chamadas = 0;
  texto = () => { chamadas += 1; return 'Sem citações em nenhuma tentativa.'; };
  const r2 = await gerar(aud.id, C.token);
  assert.strictEqual(r2.corpo.gerada_por_ia, false);
  assert.strictEqual(chamadas, 2);
});
