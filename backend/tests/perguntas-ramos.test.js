// Sprint VI — item C (complemento): ramos de borda do "Pergunte ao SAAC" (parâmetros, roteador, degradação da IA).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const fake = require('./fake-ollama');
const perg = require('../services/perguntas');
const ia = require('../services/ia');

let ollama; let ana; let orgA; let orgB; let aud1; let aud2; let audVazia;
const F = perg.FERRAMENTAS;
const ok = (nome, params) => F[nome].validar(params);
const erro = (nome, params) => assert.throws(() => F[nome].validar(params), perg.ErroFerramenta);
const resposta = (texto) => async () => ({ texto, tempo_ms: 5, modelo: 'teste' });
const escolha = (ferramentas) => JSON.stringify({ fora_de_escopo: false, ferramentas });

before(async () => {
  await h.iniciar();
  ollama = await fake.criar();
  process.env.OLLAMA_URL = ollama.url;
  process.env.OLLAMA_MODEL = 'llama3.2:3b';
  process.env.OLLAMA_TIMEOUT_MS = '1500';
  const admin = await h.novoUsuario('Admin');
  ana = await h.novoUsuario('Ana');
  orgA = await h.novoOrgao(admin.token, 'Prefeitura de Vila Nova', 'Prefeitura');
  orgB = await h.novoOrgao(admin.token, 'Prefeitura de Alfa', 'Prefeitura');
  const criar = async (titulo, orgao) => (await h.req('POST', '/auditorias', { token: ana.token, body: {
    titulo, escopo: 'Escopo de teste', periodo_inicio: '2026-01-01', periodo_fim: '2026-12-31', orgao_id: orgao.id, responsavel_id: ana.usuario.id } })).corpo.auditoria;
  aud1 = await criar('Auditoria de Contratos 2026', orgA);
  aud2 = await criar('Auditoria de Contratos 2027', orgA);
  audVazia = await criar('Auditoria Vazia de Teste', orgB);
  const a1 = await h.novoAchado(ana.token, orgA.id, { titulo: 'Contrato sem fiscal designado', severidade: 'Crítico', auditoria_id: aud1.id });
  await h.novoAchado(ana.token, orgA.id, { titulo: 'Diárias sem relatório', severidade: 'Alto', auditoria_id: aud1.id });
  await h.novoAchado(ana.token, orgB.id, { titulo: 'Portal desatualizado', severidade: 'Baixo' });
  h.db.prepare("UPDATE achados SET prazo_limite = '2020-01-01' WHERE id = ?").run(a1.id);
  h.db.prepare("INSERT INTO planos_acao (achado_id, descricao, responsavel, prazo, status) VALUES (?, 'Designar fiscal dos contratos', 'Setor jurídico', '2020-02-01', 'Pendente')").run(a1.id);
});
after(async () => { await ollama.fechar(); await h.encerrar(); });

test('parâmetros: números em texto, limites, enums e nomes de órgão/auditoria (ambíguo, curto, inexistente, tipo errado)', () => {
  assert.strictEqual(ok('listarAtrasados', { limite: '3' }).limite, 3);
  assert.strictEqual(ok('listarAtrasados', {}).limite, 5);
  erro('listarAtrasados', { limite: 'abc' });
  erro('listarAtrasados', { limite: 0 });
  erro('achadosPorMes', { meses: 13 });
  assert.strictEqual(ok('achadosPorMes', {}).meses, 6);
  erro('topOrgaos', { criterio: 'por_cor' });
  assert.strictEqual(ok('topOrgaos', {}).criterio, 'pior_indice');
  assert.strictEqual(ok('contarAchados', { status: 'Em aberto', atrasados: 'true', auditoria_id: String(aud1.id), orgao_id: orgA.id }).atrasados, true);
  assert.strictEqual(ok('contarAchados', { atrasados: false }).atrasados, false);
  erro('contarAchados', { status: 'Fechado' });
  erro('contarAchados', { orgao_nome: 'ab' });
  erro('contarAchados', { orgao_nome: 123 });
  erro('contarAchados', { orgao_nome: 'prefeitura' }); // ambíguo: duas prefeituras
  erro('contarAchados', { orgao_nome: 'Ministério da Marte' });
  assert.strictEqual(ok('contarAchados', { orgao_nome: 'Vila Nova' }).orgao.id, orgA.id);
  assert.strictEqual(ok('indiceOrgao', { orgao_nome: 'prefeitura de alfa e outras' }).orgao.id, orgB.id); // o nome do órgão está contido no texto
  erro('resumoAuditoria', { auditoria_titulo: 'contratos' }); // ambígua
  erro('resumoAuditoria', { auditoria_titulo: 'inexistente' });
  erro('resumoAuditoria', { auditoria_titulo: 'x' });
  assert.strictEqual(ok('resumoAuditoria', { auditoria_titulo: 'contratos 2027' }).auditoria.id, aud2.id);
  erro('buscarSemelhantes', { texto: 'x'.repeat(301) });
  erro('buscarSemelhantes', { texto: 42 });
});

test('execução: ranking por cada critério, atrasados por órgão, planos vencidos, auditoria vazia e meses', () => {
  for (const criterio of ['achados_abertos', 'atrasados', 'pior_indice']) {
    const r = F.topOrgaos.executar(ok('topOrgaos', { criterio, limite: 2 }));
    assert.match(r.fato, /^Órgãos com /);
    assert.strictEqual(r.dados.orgaos.length, 2);
  }
  const at = F.listarAtrasados.executar(ok('listarAtrasados', { orgao_nome: 'Vila Nova' }));
  assert.match(at.fato, /em Prefeitura de Vila Nova\. Os mais atrasados/);
  const sem = F.listarAtrasados.executar(ok('listarAtrasados', { orgao_nome: 'Alfa' }));
  assert.strictEqual(sem.fato, 'Não há achados atrasados em Prefeitura de Alfa.');
  assert.match(F.listarAtrasados.executar(ok('listarAtrasados', {})).fato, /^Há 1 achado\(s\) atrasado\(s\)\. Os mais/);
  const pv = F.planosVencidos.executar(ok('planosVencidos', {}));
  assert.match(pv.fato, /^Há 1 plano\(s\) de ação vencido\(s\)\..*Designar fiscal dos contratos.*01\/02\/2020|02\/2020/);
  const vazia = F.resumoAuditoria.executar(ok('resumoAuditoria', { auditoria_id: audVazia.id }));
  assert.match(vazia.fato, /0 achado\(s\).*sem percentual de resolvidos.*sem risco médio/);
  assert.match(F.resumoAuditoria.executar(ok('resumoAuditoria', { auditoria_id: aud1.id })).fato, /2 achado\(s\) \(1 crítico\(s\), 1 alto\(s\).*risco médio [\d,]+/);
  assert.match(F.achadosPorMes.executar(ok('achadosPorMes', { meses: 2 })).fato, /^Achados por mês/);
  assert.match(F.contarAchados.executar(ok('contarAchados', { auditoria_id: aud1.id, orgao_id: orgA.id, status: 'Em aberto', atrasados: true })).fato, /auditoria \d+, atrasados\): 1\./);
  assert.strictEqual(F.contarAchados.executar(ok('contarAchados', {})).dados.total, 3);
});

test('validarEscolha: tipos de ferramenta ruins e parâmetros não objeto; prompts e validarResposta', () => {
  assert.throws(() => perg.validarEscolha('[1,2]'), perg.ErroFerramenta);
  assert.throws(() => perg.validarEscolha(JSON.stringify({ ferramentas: [null] })), perg.ErroFerramenta);
  assert.strictEqual(perg.validarEscolha(escolha([{ nome: 'planosVencidos', parametros: 'x' }])).plano[0].nome, 'planosVencidos');
  assert.throws(() => perg.validarEscolha('{"ferramentas": "nenhuma"}'), perg.ErroFerramenta);
  assert.match(perg.promptEscolha('Quantos achados?', 'ferramenta inexistente'), /Sua resposta anterior foi recusada: ferramenta inexistente/);
  const fatos = [{ n: 1, fato: 'Quantidade de achados: 3.' }];
  assert.strictEqual(perg.validarResposta('', fatos), false);
  assert.strictEqual(perg.validarResposta(`Há 3 achados [1]. ${'x'.repeat(900)}`, fatos), false);
  assert.strictEqual(perg.validarResposta('Há 3 achados [1].', fatos), true);
});

test('roteador: auditoria (título e número), órgão+índice, ranking, meses, parecidos, atrasados por órgão e contagem com status', () => {
  const nome = (q) => perg.roteador(q).plano.map((p) => p.nome);
  assert.deepStrictEqual(nome('como está a Auditoria Vazia de Teste?'), ['resumoAuditoria']);
  assert.deepStrictEqual(nome(`resumo da auditoria ${aud1.id}`), ['resumoAuditoria']);
  assert.deepStrictEqual(nome('resumo da auditoria 9999'), []);
  assert.deepStrictEqual(nome('qual o índice da Prefeitura de Alfa?'), ['indiceOrgao']);
  assert.deepStrictEqual(nome('ranking de órgãos com mais achados'), ['topOrgaos']);
  assert.deepStrictEqual(nome('achados parecidos com contrato sem fiscal'), ['buscarSemelhantes']);
  const atras = perg.roteador('achados atrasados da Prefeitura de Vila Nova').plano[0];
  assert.strictEqual(atras.nome, 'listarAtrasados');
  assert.strictEqual(atras.params.orgao.id, orgA.id);
  const cont = perg.roteador('quantos achados Em análise estão atrasados na Prefeitura de Alfa?').plano[0];
  assert.deepStrictEqual([cont.nome, cont.params.status, cont.params.atrasados, cont.params.orgao.id], ['contarAchados', 'Em análise', true, orgB.id]);
  assert.deepStrictEqual(nome('bom dia'), []);
});

test('perguntar com IA injetada: erro inesperado propaga; IA fora do ar com/sem regra; fora de escopo com tema do sistema; redação com erro', async () => {
  await assert.rejects(perg.perguntar({ pergunta: 'quantos achados?', gerar: async () => { throw new TypeError('bug'); } }), TypeError);

  const fora = async () => { throw new ia.ErroIA('IA local indisponível.', 503); };
  const r1 = await perg.perguntar({ pergunta: 'quantos achados críticos existem?', gerar: fora });
  assert.strictEqual(r1.modo, 'regras');
  assert.strictEqual(r1.redigida_pela_ia, false);
  assert.match(r1.resposta, /^Com base nos dados do SAAC: Quantidade de achados \(severidade Crítico\): 1\. \[1\]$/);
  const r2 = await perg.perguntar({ pergunta: 'qual a capital da França?', gerar: fora });
  assert.strictEqual(r2.modo, 'recusa');
  await assert.rejects(perg.perguntar({ pergunta: 'explique a situação dos achados em detalhes', gerar: fora }), ia.ErroIA);

  // o modelo diz "fora de escopo" mas a pergunta é do sistema e o roteador a entende → responde
  const r3 = await perg.perguntar({ pergunta: 'quantos achados atrasados existem?', gerar: resposta('{"fora_de_escopo": true, "ferramentas": []}') });
  assert.strictEqual(r3.modo, 'regras');
  // ...e se o roteador não entende, é "sem resposta"
  const r4 = await perg.perguntar({ pergunta: 'fale sobre os achados e seus responsáveis', gerar: resposta('{"fora_de_escopo": true, "ferramentas": []}') });
  assert.strictEqual(r4.modo, 'sem_resposta');
  // fora de escopo de verdade
  assert.strictEqual((await perg.perguntar({ pergunta: 'qual a receita de bolo?', gerar: resposta('{"fora_de_escopo": true, "ferramentas": []}') })).modo, 'recusa');

  // escolha ok, mas a redação cai (ErroIA) → texto fixo
  let n = 0;
  const gerar = async () => { n += 1; if (n === 1) return { texto: escolha([{ nome: 'contarAchados', parametros: {} }]), tempo_ms: 1, modelo: 'm' }; throw new ia.ErroIA('timeout', 504); };
  const r5 = await perg.perguntar({ pergunta: 'quantos achados existem no total?', gerar });
  assert.strictEqual(r5.modo, 'llm');
  assert.strictEqual(r5.redigida_pela_ia, false);
  assert.match(r5.resposta, /^Com base nos dados do SAAC: /);
  // redação com erro não-IA propaga
  n = 0;
  await assert.rejects(perg.perguntar({ pergunta: 'quantos achados existem no total?', gerar: async () => { n += 1; if (n === 1) return { texto: escolha([{ nome: 'contarAchados', parametros: {} }]), tempo_ms: 1, modelo: 'm' }; throw new RangeError('x'); } }), RangeError);
});

test('buscarSemelhantes sem embeddings disponíveis: o fato diz que a consulta depende da IA e a resposta continua', async () => {
  ollama.modoEmbed = 'sem-modelo';
  try {
    const gerar = async (prompt) => ({ texto: prompt.includes('roteador do SAAC') ? escolha([{ nome: 'buscarSemelhantes', parametros: { texto: 'contrato sem fiscal designado' } }]) : 'Não foi possível consultar [1].', tempo_ms: 1, modelo: 'm' });
    const r = await perg.perguntar({ pergunta: 'há achados parecidos com contrato sem fiscal?', gerar });
    assert.match(r.fontes[0].fato, /depende da IA local de embeddings, que está indisponível/);
    assert.strictEqual(r.fontes[0].consulta, '(não executada)');
  } finally { ollama.modoEmbed = 'ok'; }
  const bom = await F.buscarSemelhantes.executar(ok('buscarSemelhantes', { texto: 'assunto totalmente diferente xyz' }));
  assert.match(bom.fato, /Achados parecidos|Nenhum achado cadastrado é parecido/);
});
