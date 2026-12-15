// Verificação no navegador da Sprint VI (banco temporário, Ollama FALSO): Auditorias, severidade híbrida com evidências,
// importação com revisão, Qualidade da IA, Pergunte ao SAAC e resumo executivo.
//   PLAYWRIGHT_DIR=<pasta com node_modules/playwright-core> [CHROMIUM_EXE=<chrome>] node scripts/verificacao-sprint6.js
// Salva os prints em docs/prints/sprint6-*.png e falha se houver erro de JavaScript no console.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { subir } = require('./arnes-navegador');

const PRINTS = path.join(__dirname, '..', 'docs', 'prints');
const RELATORIO = fs.readFileSync(path.join(__dirname, '..', 'docs', 'ia', 'exemplo_relatorio.txt'), 'utf8');
const hoje = (dias) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

const ACHADOS_DO_TEXTO = [
  ['Fracionamento', 'Fracionamento de despesas para evitar licitação', 'Material de escritório dividido em 14 dispensas com o mesmo fornecedor, somando R$ 480.000,00.', 'Alto', 'dividiu a compra de material de escritório em 14 dispensas de licitação ao longo de 2025'],
  ['sem fiscal designado', 'Contratos de serviços sem fiscal designado', 'Doze contratos vigentes sem fiscal e sem atesto da execução.', 'Alto', 'Nenhum deles possui fiscal formalmente designado'],
  ['Medicamentos vencidos', 'Medicamentos vencidos no estoque', 'Lotes com validade expirada misturados ao estoque disponível, no valor de R$ 120.000,00.', 'Alto', 'lotes de medicamentos com validade expirada misturados ao estoque disponível'],
  ['Diárias de viagem', 'Diárias pagas sem relatório de viagem', 'Em 31 viagens as diárias foram pagas sem relatório.', 'Médio', 'as diárias foram pagas sem que o servidor anexasse o relatório de viagem'],
  ['Portal da transparência', 'Portal da transparência desatualizado', 'Informações de despesas com atraso na publicação.', 'Baixo', 'informações de despesas atualizadas apenas até dois meses antes'],
  ['Acúmulo irregular', 'Acúmulo irregular de cargos na folha', 'Identificados 17 servidores com acúmulo de cargos, com pagamento indevido de R$ 380.000,00.', 'Alto', 'identificou 17 servidores com acúmulo de cargos incompatíveis em horário e função'],
];

// O "modelo" falso: decide pelo esquema de saída pedido (format) ou pelo texto do prompt
function respostaDoModelo(corpo) {
  const req = corpo.format && corpo.format.required ? corpo.format.required[0] : '';
  const prompt = corpo.prompt;
  if (req === 'severidade') return JSON.stringify({ severidade: 'Alto', justificativa: 'Falha de controle com risco financeiro relevante.', confianca: 'alta' });
  if (req === 'achados') {
    const bloco = prompt.split('<texto>').pop();
    return JSON.stringify({ achados: ACHADOS_DO_TEXTO.filter(([chave]) => bloco.includes(chave)).map(([, titulo, descricao, severidade_sugerida, trecho_origem]) => ({ titulo, descricao, severidade_sugerida, trecho_origem })) });
  }
  if (req === 'fora_de_escopo') {
    const q = prompt.split('<pergunta>').pop();
    if (/receita|bolo/.test(q)) return JSON.stringify({ fora_de_escopo: true, ferramentas: [] });
    let f = { nome: 'contarAchados', parametros: {} };
    if (/cr[ií]ticos/.test(q)) f = { nome: 'contarAchados', parametros: { severidade: 'Crítico', status: 'Em aberto' } };
    else if (/atrasados/.test(q)) f = { nome: 'listarAtrasados', parametros: { limite: 3 } };
    else if (/pior/.test(q)) f = { nome: 'topOrgaos', parametros: { limite: 3, criterio: 'pior_indice' } };
    else if (/planos/.test(q)) f = { nome: 'planosVencidos', parametros: {} };
    return JSON.stringify({ fora_de_escopo: false, ferramentas: [f] });
  }
  if (prompt.includes('resumo executivo')) return 'A auditoria foi analisada com base nos indicadores calculados [2][3], com atenção aos prazos e ao risco dos achados [4].';
  if (prompt.includes('FATOS:')) return 'Segundo os dados do sistema, esta é a resposta à sua pergunta [1].';
  return 'Recomendação de teste: revisar os controles internos e formalizar o processo.';
}

async function main() {
  fs.mkdirSync(PRINTS, { recursive: true });
  const ambiente = await subir();
  ambiente.ollama.respostaFn = respostaDoModelo;
  const p = await ambiente.pagina();
  let numero = 0;
  const print = async (nome) => {
    numero += 1;
    await p.screenshot({ path: path.join(PRINTS, `sprint6-${String(numero).padStart(2, '0')}-${nome}.png`), fullPage: true });
    console.log(`ok ${numero}. ${nome}`);
  };
  const ver = (seletor, texto) => p.locator(seletor).filter({ hasText: texto }).first().waitFor({ timeout: 10000 });
  const selecionar = async (seletor, parcial) => {
    await p.waitForFunction(([s, t]) => [...(document.querySelector(s)?.options || [])].some((o) => o.textContent.includes(t)), [seletor, parcial], { timeout: 10000 }).catch(() => {});
    const valor = await p.evaluate(([s, t]) => [...document.querySelector(s).options].find((o) => o.textContent.includes(t))?.value, [seletor, parcial]);
    assert.ok(valor, `opção "${parcial}" não encontrada em ${seletor}`);
    await p.selectOption(seletor, valor);
  };
  const api = (caminho, opcoes) => p.evaluate(([c, o]) => api(c, o), [caminho, opcoes || {}]);

  try {
    await p.goto(`${ambiente.front}/login.html`);
    await p.fill('#email', 'admin@saac.demo');
    await p.fill('#senha', 'admin123');
    await p.click('#btn-login');
    await p.waitForURL('**/dashboard.html');

    // ---------- Auditorias ----------
    await p.goto(`${ambiente.front}/auditorias.html`);
    await ver('#tbody-auditorias tr', 'Auditoria de contratos e licitações 2025');
    await print('auditorias-lista');

    // órgão e achados próprios para o fluxo (um Crítico em aberto sem plano e um Médio)
    const orgao = (await api('/orgaos', { method: 'POST', body: JSON.stringify({ nome: 'Fundação Municipal de Cultura', tipo: 'Fundação' }) })).dados.orgao;
    const crit = (await api('/achados', { method: 'POST', body: JSON.stringify({ titulo: 'Convênio sem prestação de contas', descricao: 'Convênio de R$ 50.000,00 sem prestação de contas entregue.', severidade: 'Crítico', orgao_id: orgao.id }) })).dados.achado;
    await api('/achados', { method: 'POST', body: JSON.stringify({ titulo: 'Acervo sem inventário atualizado', descricao: 'O inventário do acervo está desatualizado desde 2023.', severidade: 'Médio', orgao_id: orgao.id }) });

    await p.reload();
    await ver('#tbody-auditorias tr', 'Auditoria de contratos');
    await p.click('#btn-nova-auditoria');
    await p.fill('#auditoria-titulo', 'Auditoria da Fundação de Cultura 2026');
    await p.fill('#auditoria-escopo', 'Convênios, prestação de contas e inventário do acervo');
    await p.fill('#auditoria-inicio', hoje(-30));
    await p.fill('#auditoria-fim', hoje(60));
    await selecionar('#auditoria-orgao', 'Fundação Municipal de Cultura');
    await p.selectOption('#auditoria-responsavel', { index: 1 });
    await print('auditorias-form-nova');
    await p.click('#btn-salvar-auditoria');
    await ver('#tbody-auditorias tr', 'Auditoria da Fundação de Cultura 2026');

    // editar pela tela
    await p.locator('#tbody-auditorias tr').filter({ hasText: 'Auditoria da Fundação de Cultura 2026' }).locator('[data-editar]').click();
    await p.fill('#auditoria-titulo', 'Auditoria da Fundação de Cultura 2026 (revisada)');
    await p.click('#btn-salvar-auditoria');
    await ver('#tbody-auditorias tr', '(revisada)');
    await p.locator('#tbody-auditorias tr').filter({ hasText: '(revisada)' }).locator('a').first().click();
    await p.waitForURL('**/auditoria.html?id=*');
    await ver('#aud-titulo', '(revisada)');
    await print('auditoria-detalhe-planejada');

    // transição inválida (pular etapa) recusada pelo servidor
    const id = new URL(p.url()).searchParams.get('id');
    const atual = (await api(`/auditorias/${id}`)).dados.auditoria;
    const invalida = await api(`/auditorias/${id}`, { method: 'PUT', body: JSON.stringify({ ...atual, periodo_inicio: atual.periodo_inicio, status: 'Concluída', versao: atual.versao }) });
    assert.strictEqual(invalida.status, 409, `pular de Planejada para Concluída devia dar 409 (veio ${invalida.status}: ${invalida.dados.erro})`);
    console.log(`ok transição inválida recusada (${invalida.status}): ${invalida.dados.erro}`);

    // iniciar execução, vincular achados
    await p.click('[data-destino="Em execução"]');
    await p.click('#btn-confirmar-estado');
    await ver('#botoes-estado button', 'Concluir');
    await p.click('#btn-vincular');
    await p.locator('#lista-vinculo input[type=checkbox]').first().waitFor();
    await p.locator('#lista-vinculo input[type=checkbox]').evaluateAll((cs) => cs.forEach((c) => { c.checked = true; }));
    await print('auditoria-vincular-achados');
    await p.click('#btn-confirmar-vincular');
    await ver('#tbody-achados tr', 'Convênio sem prestação de contas');
    await print('auditoria-em-execucao');

    // concluir é bloqueado: Crítico em aberto sem plano
    await p.click('[data-destino="Concluída"]');
    await p.click('#btn-confirmar-estado');
    await ver('#alerta-estado', 'plano');
    await print('auditoria-conclusao-bloqueada');
    await p.click('#btn-cancelar-estado');

    // com o plano criado, conclui
    await api(`/achados/${crit.id}/planos`, { method: 'POST', body: JSON.stringify({ descricao: 'Exigir a prestação de contas do convênio', responsavel: 'Setor de convênios', prazo: hoje(20) }) });
    await p.reload();
    await p.click('[data-destino="Concluída"]');
    await p.click('#btn-confirmar-estado');
    await ver('#botoes-estado', 'Reabrir');
    await print('auditoria-concluida');

    // relatório com resumo executivo (D)
    await p.goto(`${ambiente.front}/auditoria-relatorio.html?id=${id}&resumo=1`);
    await ver('#rel-ia-texto', 'indicadores');
    await print('auditoria-relatorio-resumo-executivo');

    // ---------- Severidade híbrida com evidências ----------
    await p.goto(`${ambiente.front}/achados.html`);
    await p.click('#btn-novo-achado');
    await p.fill('#achado-titulo', 'Contrato assinado sem licitação');
    await p.fill('#achado-descricao', 'Contrato de serviços firmado com dispensa de licitação indevida e sem fiscal designado.');
    await selecionar('#achado-orgao', 'Prefeitura Municipal');
    await p.click('#btn-sugerir-sev');
    await p.locator('#sev-resultado').waitFor({ state: 'visible', timeout: 15000 });
    await print('achado-severidade-achados-parecidos-apoio');
    await p.keyboard.press('Escape');

    // ---------- Importar relatório com revisão ----------
    await p.goto(`${ambiente.front}/importar.html`);
    await selecionar('#imp-auditoria', 'Auditoria de contratos e licitações 2025');
    await p.fill('#imp-texto', RELATORIO);
    await p.click('#btn-analisar');
    await p.locator('#passo-revisao').waitFor({ state: 'visible', timeout: 30000 });
    await print('importar-revisao');
    // o vetor do Ollama falso é grosseiro e marca vários como duplicata (desmarcados): o auditor revisa e marca 4
    await p.locator('.cand-marcar').evaluateAll((cs) => cs.forEach((c, i) => { c.checked = i < 4; }));
    await p.click('#btn-gravar');
    await p.locator('#passo-final').waitFor({ state: 'visible', timeout: 15000 }).catch(async (e) => {
      throw new Error(`gravação da importação não concluiu: ${await p.locator('#imp-alerta-grav').innerText()}`, { cause: e });
    });
    await print('importar-gravado');

    // ---------- Qualidade da IA (administrador) ----------
    await p.goto(`${ambiente.front}/qualidade-ia.html`);
    await p.waitForLoadState('networkidle');
    await print('qualidade-da-ia');

    // ---------- Pergunte ao SAAC ----------
    await p.goto(`${ambiente.front}/perguntar.html`);
    await p.click('#chat-sugestoes button[data-q^="Quantos achados cr"]');
    await ver('.chat-ia', 'Fontes e consultas');
    await p.click('#chat-sugestoes button[data-q^="Quais são os achados atrasados"]');
    await p.waitForFunction(() => document.querySelectorAll('.chat-ia').length >= 2 && !document.body.innerText.includes('Consultando os dados'));
    await p.fill('#chat-pergunta', 'Qual a melhor receita de bolo de chocolate?');
    await p.click('#chat-enviar');
    await p.waitForFunction(() => !document.body.innerText.includes('Consultando os dados'));
    await print('pergunte-ao-saac');
  } finally {
    await ambiente.descer();
  }
  assert.deepStrictEqual(ambiente.erros, [], `erros no navegador:\n${ambiente.erros.join('\n')}`);
  console.log('Verificação da Sprint VI concluída sem erros de JavaScript.');
}

main().catch((e) => { console.error(e); process.exit(1); });
