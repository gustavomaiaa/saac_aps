// dashboard.js — indicadores reais vindos de GET /api/dashboard
document.getElementById('menu').innerHTML = montarMenu('dashboard.html');

const COR_SEVERIDADE = { 'Crítico': 'var(--vermelho)', 'Alto': 'var(--laranja)', 'Médio': 'var(--amarelo)', 'Baixo': 'var(--verde)' };
const COR_STATUS = { 'Em aberto': '#2563eb', 'Em análise': '#ca8a04', 'Implementado': '#16a34a', 'Rejeitado': '#dc2626' };

// Barras horizontais em CSS puro. itens: [{ rotulo, valor, cor }]
function barras(itens) {
  if (itens.length === 0 || itens.every((i) => i.valor === 0)) return '<div class="vazio">Sem dados para exibir.</div>';
  const maximo = Math.max(1, ...itens.map((i) => i.valor));
  return itens.map((i) => `
    <div class="barra-linha">
      <span class="barra-rotulo" title="${esc(i.rotulo)}">${esc(i.rotulo)}</span>
      <div class="barra-trilho"><div class="barra-preenchimento" style="width:${(i.valor / maximo) * 100}%; background:${i.cor || 'var(--azul-claro)'};"></div></div>
      <span class="barra-valor">${i.valor}</span>
    </div>`).join('');
}

const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const rotuloMes = (mes) => `${NOMES_MES[Number(mes.slice(5)) - 1]}/${mes.slice(2, 4)}`;

// Barras agrupadas (abertos e resolvidos) com legenda, dica ao passar o mouse e visão em tabela
function graficoMeses(meses) {
  if (!meses.length) return '<div class="vazio">Sem dados para exibir.</div>';
  const maximo = Math.max(1, ...meses.flatMap((m) => [m.abertos, m.resolvidos]));
  const coluna = (m, serie, nome) => `<div class="grafico-coluna" title="${nome} em ${rotuloMes(m.mes)}: ${m[serie]}">
      <span>${m[serie] || ''}</span><div class="serie-${serie}" style="height:${(m[serie] / maximo) * 85}%"></div></div>`;
  return `
    <div class="grafico-legenda"><span><i class="serie-abertos"></i>Abertos</span><span><i class="serie-resolvidos"></i>Resolvidos</span></div>
    <div class="grafico-meses">${meses.map((m) => `
      <div class="grafico-mes">
        <div class="grafico-colunas">${coluna(m, 'abertos', 'Abertos')}${coluna(m, 'resolvidos', 'Resolvidos')}</div>
        <div class="grafico-rotulo">${rotuloMes(m.mes)}</div>
      </div>`).join('')}</div>
    <details class="ia-base"><summary>Ver em tabela</summary>
      <ul>${meses.map((m) => `<li>${rotuloMes(m.mes)}: ${m.abertos} aberto(s), ${m.resolvidos} resolvido(s)</li>`).join('')}</ul></details>`;
}

async function carregarDashboard() {
  const alerta = document.getElementById('alerta-dashboard');
  const carregando = document.getElementById('carregando-dashboard');
  try {
    const { ok, dados } = await api('/dashboard');
    if (!ok) throw new Error(dados.erro || 'Não foi possível carregar o dashboard.');

    document.getElementById('cards-totais').innerHTML = `
      <div class="card-total"><span>${dados.total_achados}</span><p>Achados</p></div>
      <div class="card-total"><span>${dados.total_orgaos}</span><p>Órgãos</p></div>
      <div class="card-total sev-critico"><span>${dados.por_severidade['Crítico']}</span><p>Críticos</p></div>
      <div class="card-total"><span>${dados.por_status['Em aberto']}</span><p>Em aberto</p></div>`;
    const ouTraco = (valor, sufixo = '') => (valor === null ? '—' : `${String(valor).replace('.', ',')}${sufixo}`);
    document.getElementById('cards-prazos').innerHTML = `
      <a class="card-total sev-critico" href="achados.html?atrasados=1"><span>${dados.atrasados}</span><p>Achados atrasados</p></a>
      <div class="card-total"><span>${ouTraco(dados.taxa_resolucao, '%')}</span><p>Taxa de resolução</p></div>
      <div class="card-total"><span>${ouTraco(dados.tempo_medio_resolucao_dias)}</span><p>Tempo médio de resolução (dias)</p></div>
      <div class="card-total sev-critico"><span>${dados.planos_vencidos}</span><p>Planos vencidos</p></div>`;
    document.getElementById('grafico-meses').innerHTML = graficoMeses(dados.por_mes);
    document.getElementById('barras-severidade').innerHTML =
      barras(Object.entries(dados.por_severidade).map(([rotulo, valor]) => ({ rotulo, valor, cor: COR_SEVERIDADE[rotulo] })));
    document.getElementById('barras-status').innerHTML =
      barras(Object.entries(dados.por_status).map(([rotulo, valor]) => ({ rotulo, valor, cor: COR_STATUS[rotulo] })));
    document.getElementById('barras-orgaos').innerHTML =
      barras(dados.top_orgaos.map((o) => ({ rotulo: o.nome, valor: o.total_achados })));
    document.getElementById('painel').style.display = 'block';
  } catch (erro) {
    alerta.className = 'alerta erro-geral';
    alerta.textContent = erro instanceof TypeError
      ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
  } finally {
    carregando.style.display = 'none';
  }
}

async function carregarUsuario() {
  const { ok, dados } = await api('/auth/verify');
  if (ok && dados.usuario) {
    document.getElementById('boas-vindas').textContent = `Bem-vindo(a) de volta, ${dados.usuario.nome} (${dados.usuario.area}).`;
  }
}

// --- IA local: análise de padrões e métricas ---
function listaObj(obj) {
  const itens = Object.entries(obj);
  return itens.length ? itens.map(([k, v]) => `${esc(k)}: ${v}`).join('<br>') : '—';
}

async function carregarMetricas() {
  const alvo = document.getElementById('metricas-ia');
  try {
    const { ok, dados } = await api('/ia/metricas');
    if (!ok) throw new Error(dados.erro);
    const taxa = dados.taxa_aceitacao === null ? '—' : `${dados.taxa_aceitacao}%`;
    alvo.innerHTML = `
      <div class="card-total"><span>${dados.total_usos}</span><p>Usos da IA</p></div>
      <div class="card-total"><span>${dados.total_usos ? (dados.tempo_medio_ms / 1000).toFixed(1) + 's' : '—'}</span><p>Tempo médio</p></div>
      <div class="card-total"><span>${taxa}</span><p>Taxa de aceitação (${dados.aceitas} aceitas / ${dados.descartadas} descartadas)</p></div>
      <div class="card-total"><span>${dados.por_tipo.recomendacao} / ${dados.por_tipo.severidade} / ${dados.por_tipo.padroes} / ${dados.por_tipo.prazo}</span><p>Usos: recomendação / severidade / padrões / prazo</p></div>`;
  } catch (e) {
    alvo.innerHTML = '<div class="vazio">Não foi possível carregar as métricas.</div>';
  }
}

document.getElementById('btn-analisar').addEventListener('click', async () => {
  const btn = document.getElementById('btn-analisar');
  const erroEl = document.getElementById('padroes-erro');
  erroEl.style.display = 'none';
  document.getElementById('padroes-resultado').style.display = 'none';
  document.getElementById('padroes-carregando').style.display = 'block';
  btn.disabled = true;
  try {
    const { ok, dados } = await api('/ia/padroes');
    if (!ok) throw new Error(dados.erro || 'Não foi possível analisar os padrões.');
    const e = dados.estatisticas;
    document.getElementById('padroes-meta').textContent = `Modelo: ${dados.modelo} · Tempo de resposta: ${(dados.tempo_ms / 1000).toFixed(1)}s`
      + (dados.linhas_substituidas > 0 ? ` · ${dados.linhas_substituidas} linha(s) padronizada(s) pelo sistema (regras de validação)` : '');
    document.getElementById('padroes-estatisticas').innerHTML = `
      <div><b>Total de achados</b>${e.total_achados}</div>
      <div><b>Por severidade</b>${listaObj(e.por_severidade)}</div>
      <div><b>Por tipo de órgão</b>${listaObj(e.por_tipo_orgao)}</div>
      <div><b>Órgãos reincidentes (3+)</b>${e.orgaos_reincidentes.length ? e.orgaos_reincidentes.map((o) => `${esc(o.nome)}: ${o.total}`).join('<br>') : '—'}</div>
      <div><b>Por mês</b>${listaObj(e.por_mes)}</div>`;
    document.getElementById('padroes-fatos').innerHTML = dados.fatos.map((f, i) => `<li><b>[${i + 1}]</b> ${esc(f)}</li>`).join('');
    document.getElementById('padroes-texto').textContent = dados.analise;
    document.getElementById('padroes-texto').classList.toggle('sem-interpretacao', !dados.interpretado);
    if (!dados.interpretado) document.querySelector('#painel-padroes .ia-base').open = true; // fallback: mostra os fatos
    document.getElementById('padroes-resultado').style.display = 'block';
    try { sessionStorage.setItem('saac_padroes', JSON.stringify(dados)); } catch (err) { /* opcional (usado no relatório) */ }
    carregarMetricas();
  } catch (erro) {
    erroEl.style.display = 'block';
    erroEl.textContent = erro instanceof TypeError ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
  } finally {
    document.getElementById('padroes-carregando').style.display = 'none';
    btn.disabled = false;
  }
});

obterToken();
carregarMetricas();
carregarUsuario().catch(() => { document.getElementById('boas-vindas').textContent = 'Erro ao verificar sessão.'; });
carregarDashboard();
