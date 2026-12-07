// Verificação no navegador do fluxo da demonstração da Sprint V (banco temporário, Ollama falso).
//   PLAYWRIGHT_DIR=<pasta com node_modules/playwright-core> [CHROMIUM_EXE=<chrome>] node scripts/verificacao-sprint5.js
// Salva os prints em docs/prints/sprint5-*.png e falha se houver erro de JavaScript no console.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { subir } = require('./arnes-navegador');

const PRINTS = path.join(__dirname, '..', 'docs', 'prints');
const amanha = (dias) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

async function main() {
  fs.mkdirSync(PRINTS, { recursive: true });
  const ambiente = await subir();
  const p = await ambiente.pagina();
  let numero = 0;
  const print = async (nome) => {
    numero += 1;
    await p.screenshot({ path: path.join(PRINTS, `sprint5-${String(numero).padStart(2, '0')}-${nome}.png`) });
    console.log(`ok ${numero}. ${nome}`);
  };
  const texto = async (seletor, esperado) => {
    await p.locator(seletor).filter({ hasText: esperado }).first().waitFor({ timeout: 8000 });
  };
  const linha = (titulo) => p.locator('#tbody-achados tr').filter({ hasText: titulo });
  const abrirAchado = async (titulo) => {
    await linha(titulo).locator('[data-editar]').click();
    await texto('#ajuda-status', 'é possível ir para'); // espera o detalhe do servidor
  };
  const salvarAchado = () => p.click('#btn-salvar-achado');
  const fechado = () => p.locator('#overlay-form.aberto').waitFor({ state: 'detached' });

  try {
    // 1. Login
    await p.goto(`${ambiente.front}/login.html`);
    await p.fill('#email', 'admin@saac.demo');
    await p.fill('#senha', 'admin123');
    await p.click('#btn-login');
    await p.waitForURL('**/dashboard.html');
    await p.locator('#cards-prazos').getByText('Achados atrasados').waitFor();
    await print('login-dashboard');

    // 2. Criar órgão
    await p.goto(`${ambiente.front}/orgaos.html`);
    await p.click('#btn-novo-orgao');
    await p.fill('#orgao-nome', 'Secretaria de Educação');
    await p.selectOption('#orgao-tipo', 'Secretaria');
    await p.click('#btn-salvar-orgao');
    await texto('#tbody-orgaos tr', 'Secretaria de Educação');
    await print('orgao-criado');

    // 3. Criar achado
    const TITULO = 'Merenda sem controle de estoque';
    await p.goto(`${ambiente.front}/achados.html`);
    await p.click('#btn-novo-achado');
    await p.fill('#achado-titulo', TITULO);
    await p.fill('#achado-descricao', 'Não há registro de entrada e saída dos itens da merenda escolar.');
    await p.selectOption('#achado-orgao', { label: 'Secretaria de Educação' });
    await p.selectOption('#achado-severidade', 'Alto');
    await salvarAchado();
    await texto('#tbody-achados tr', TITULO);
    await texto('#tbody-achados tr', 'No prazo');
    await print('achado-criado-com-prazo-e-risco');

    // 4. Transição inválida: Em aberto → Implementado
    await abrirAchado(TITULO);
    await p.selectOption('#achado-status', 'Implementado');
    await salvarAchado();
    await texto('#alerta-form', 'Transição inválida');
    await p.locator('#alerta-form').scrollIntoViewIfNeeded();
    await print('transicao-invalida-bloqueada');
    await p.selectOption('#achado-status', 'Em análise');
    await salvarAchado();
    await fechado();

    // 5. Criar planos (um com prazo sugerido pela IA)
    await texto('#tbody-achados tr', 'Em análise');
    await linha(TITULO).locator('[data-planos]').click();
    await texto('#lista-planos', 'Nenhum plano');
    await p.fill('#plano-descricao', 'Implantar planilha de controle de estoque');
    await p.fill('#plano-responsavel', 'Maria Silva');
    ambiente.ollama.resposta = '{"dias": 10}';
    await p.click('#btn-sugerir-prazo');
    await texto('#prazo-ia', 'Revise antes de salvar');
    await p.locator('#prazo-ia').scrollIntoViewIfNeeded();
    await print('prazo-sugerido-pela-ia');
    await p.click('#btn-salvar-plano');
    await texto('#resumo-planos', '0 de 1');
    await p.fill('#plano-descricao', 'Treinar as merendeiras no registro diário');
    await p.fill('#plano-responsavel', 'João Pereira');
    await p.fill('#plano-prazo', amanha(15));
    await p.click('#btn-salvar-plano');
    await texto('#resumo-planos', '0 de 2');
    await print('planos-criados');

    // 6. Implementado bloqueado enquanto há plano pendente
    await p.click('#aba-dados');
    await p.selectOption('#achado-status', 'Implementado');
    await salvarAchado();
    await texto('#alerta-form', 'ainda não concluído');
    await p.locator('#alerta-form').scrollIntoViewIfNeeded();
    await print('implementado-bloqueado-por-planos');
    await p.selectOption('#achado-status', 'Em análise');

    // 7. Concluir os planos: o sistema sugere mover para Implementado
    await p.click('#aba-planos');
    for (const [indice, feitos] of [[0, '1 de 2'], [1, '2 de 2']]) {
      await p.locator('#lista-planos .cartao-plano').nth(indice).locator('[data-plano-editar]').click();
      await p.selectOption('#plano-status', 'Concluído');
      await p.click('#btn-salvar-plano');
      await texto('#resumo-planos', feitos);
    }
    await texto('#resumo-planos', 'Todos os planos foram concluídos');
    await p.locator('#resumo-planos').scrollIntoViewIfNeeded();
    await print('sugestao-de-implementado');

    // 8. Mover para Implementado
    await p.click('#btn-avancar-status');
    await texto('#alerta-planos', 'movido para "Implementado"');
    await texto('#resumo-planos', 'reabra-o');
    await print('achado-implementado');

    // 9. Desfazer com Memento
    await p.click('#aba-dados');
    await p.click('#btn-desfazer');
    await p.waitForFunction(() => document.getElementById('achado-status').value === 'Em análise');
    await p.locator('#bloco-historico').scrollIntoViewIfNeeded();
    await print('desfazer-memento');

    // 10. Rejeitar sem justificativa é bloqueado; auditoria
    await p.selectOption('#achado-status', 'Rejeitado');
    await salvarAchado();
    await texto('#alerta-form', 'justificativa');
    await print('rejeicao-sem-justificativa');
    await p.selectOption('#achado-status', 'Em análise');
    await p.click('#aba-auditoria');
    await texto('#lista-auditoria', 'Desfez a última edição');
    await print('auditoria');
    await p.click('#btn-fechar-auditoria');

    // 11. Maior risco primeiro e atrasados
    await p.selectOption('#filtro-ordem', 'risco');
    await p.click('#btn-filtrar');
    await texto('#tbody-achados tr:first-child', 'Licitação sem documentação');
    await print('maior-risco-primeiro');
    await p.check('#filtro-atrasados');
    await p.click('#btn-filtrar');
    await texto('#info-pagina', '2 achado(s)');
    await print('filtro-atrasados');

    // 12. Índice do órgão e ranking
    await p.goto(`${ambiente.front}/orgaos.html`);
    await p.selectOption('#ordem-orgaos', 'ranking');
    await texto('#tbody-orgaos tr:last-child', 'Alto risco');
    await print('ranking-de-conformidade');
    await p.getByRole('link', { name: 'Prefeitura Municipal de Vila Nova' }).click();
    await texto('#cards-orgao', 'Alto risco');
    await texto('#linha-tempo', 'Criou');
    await print('detalhe-do-orgao');

    // 13. Dashboard
    await p.goto(`${ambiente.front}/dashboard.html`);
    await texto('#cards-prazos', 'Planos vencidos');
    await p.locator('#grafico-meses .grafico-mes').first().waitFor();
    await print('dashboard-indicadores');

    // 14. Relatório
    await p.goto(`${ambiente.front}/relatorio.html`);
    await texto('#rel-resumo', 'Achados atrasados');
    assert.ok(await p.locator('#rel-achados tr').count() >= 13);
    await print('relatorio');

    assert.deepStrictEqual(ambiente.erros, [], `Erros de JavaScript:\n${ambiente.erros.join('\n')}`);
    console.log(`\nFluxo completo: ${numero} prints, nenhum erro de JavaScript.`);
  } catch (erro) {
    await p.screenshot({ path: path.join(PRINTS, 'sprint5-falha.png'), fullPage: true }).catch(() => {});
    if (ambiente.erros.length) console.error(ambiente.erros.join('\n'));
    throw erro;
  } finally {
    await ambiente.descer();
  }
}

main().catch((erro) => { console.error(erro.message); process.exit(1); });
