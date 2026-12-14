// qualidade-ia.js — tela "Qualidade da IA" (administrador): GET /ia/qualidade
document.getElementById('menu').innerHTML = montarMenu('qualidade-ia.html');

const NOME_TIPO = {
  recomendacao: 'Recomendação', padroes: 'Análise de padrões', severidade: 'Severidade sugerida', prazo: 'Prazo do plano',
  importacao: 'Importação de relatório', pergunta: 'Pergunte ao SAAC', relatorio: 'Relatório executivo',
};
const NOME_MODO = { knn: 'kNN apenas', llm: 'LLM apenas', hibrido: 'Híbrido (LLM + kNN)' };
const pct = (n) => (n === null || n === undefined ? '—' : `${String(n).replace('.', ',')}%`);
const seg = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
const cartao = (valor, rotulo) => `<div class="card-total"><span>${valor}</span><p>${rotulo}</p></div>`;

function mostrar(d) {
  document.getElementById('cards').innerHTML = [
    cartao(esc(d.modelo_atual.modelo), `Modelo atual ${d.modelo_atual.disponivel ? (d.modelo_atual.instalado ? '(pronto)' : '(não instalado)') : '(Ollama fora do ar)'}`),
    cartao(d.geral.total_usos, 'Usos da IA registrados'),
    cartao(pct(d.geral.taxa_aceitacao), 'Taxa de aceitação geral'),
    cartao(d.geral.total_usos ? seg(d.geral.tempo_medio_ms) : '—', 'Tempo médio de resposta'),
  ].join('');

  document.getElementById('tbody-tipos').innerHTML = d.por_tipo.map((t) => `
    <tr><td>${esc(NOME_TIPO[t.tipo] || t.tipo)}</td><td>${t.total}</td><td>${t.aceitas}</td><td>${t.descartadas}</td><td>${t.pendentes}</td>
      <td><b>${pct(t.taxa_aceitacao)}</b></td><td>${t.total ? seg(t.tempo_medio_ms) : '—'}</td></tr>`).join('');

  const conf = d.severidade_por_confianca;
  const niveis = ['alta', 'media', 'baixa'].filter((n) => conf[n]);
  document.getElementById('confianca').innerHTML = niveis.length ? niveis.map((n) => `
    <div class="barra-linha"><span class="barra-rotulo">Confiança ${esc(n.replace('media', 'média'))}</span>
      <span>${conf[n].total} sugestão(ões) · aceitação <b>${pct(conf[n].taxa_aceitacao)}</b></span></div>`).join('')
    : '<span class="ajuda">Ainda não há sugestões de severidade registradas.</span>';

  const b = d.benchmark;
  document.getElementById('benchmark-vazio').style.display = b ? 'none' : 'block';
  document.getElementById('benchmark-tabela').style.display = b ? 'block' : 'none';
  if (b) {
    document.getElementById('benchmark-meta').textContent = `${formatarDataHora(b.gerado_em)} · ${b.itens} achados (leave-one-out, k=${b.k})`;
    document.getElementById('tbody-benchmark').innerHTML = b.resumo.map((x) => `
      <tr><td>${esc(x.modelo)}</td><td>${esc(NOME_MODO[x.modo] || x.modo)}</td><td><b>${pct(x.acuracia)}</b></td>
        <td>${String(x.erro_ordinal_medio ?? '—').replace('.', ',')}</td><td>${seg(x.tempo_medio_ms)}</td><td>${pct(x.taxa_invalida)}</td></tr>`).join('');
    document.getElementById('benchmark-escolhido').textContent = b.escolhido ? `Modelo escolhido: ${b.escolhido.modelo} (${b.escolhido.criterio}).` : '';
  }
}

async function carregar() {
  const alerta = document.getElementById('alerta-qualidade');
  try {
    const { ok, status, dados } = await api('/ia/qualidade');
    if (status === 403) throw new Error('Somente administradores podem ver a qualidade da IA.');
    if (!ok) throw new Error(dados.erro || 'Não foi possível carregar os indicadores.');
    mostrar(dados);
    document.getElementById('conteudo').style.display = 'block';
  } catch (erro) {
    alerta.className = 'alerta erro-geral';
    alerta.textContent = erro instanceof TypeError ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
  } finally {
    document.getElementById('carregando').style.display = 'none';
  }
}

obterToken();
carregar();
