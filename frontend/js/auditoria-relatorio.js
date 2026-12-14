// auditoria-relatorio.js — relatório imprimível da auditoria (GET /auditorias/:id/relatorio); só dados do banco
document.getElementById('menu').innerHTML = montarMenu('auditorias.html');
const ID = new URLSearchParams(window.location.search).get('id');
document.getElementById('btn-voltar').href = `auditoria.html?id=${encodeURIComponent(ID || '')}`;
document.getElementById('btn-imprimir').addEventListener('click', () => window.print());

const cartao = (valor, rotulo) => `<div class="card-total"><span>${valor}</span><p>${rotulo}</p></div>`;

// Resumo executivo: fatos do SQL + narrativa curta da IA (validada no servidor). Só roda quando o usuário pede.
async function gerarResumo() {
  const botao = document.getElementById('btn-resumo-ia');
  const alerta = document.getElementById('alerta-rel');
  botao.disabled = true;
  botao.textContent = '⏳ Gerando resumo...';
  alerta.className = 'alerta';
  alerta.textContent = '';
  try {
    const { ok, dados } = await api(`/ia/relatorio-auditoria/${encodeURIComponent(ID || '0')}`);
    if (!ok) throw new Error(dados.erro || 'Não foi possível gerar o resumo.');
    document.getElementById('rel-ia-aviso').textContent = `${dados.gerada_por_ia ? '⚠️ ' : 'ℹ️ '}${dados.aviso}`;
    document.getElementById('rel-ia-texto').innerHTML = esc(dados.narrativa).replace(/\[(\d+)\]/g, '<sup class="chat-ref">[$1]</sup>');
    document.getElementById('rel-ia-fatos').innerHTML = dados.fatos.map((f) => `<li><b>[${f.n}] ${esc(f.rotulo)}</b>: ${esc(f.fato)}</li>`).join('');
    document.getElementById('rel-ia-meta').textContent = `${dados.gerada_por_ia ? `Modelo ${dados.modelo} · ` : ''}${(dados.tempo_ms / 1000).toFixed(1).replace('.', ',')} s`;
    document.getElementById('rel-ia').style.display = 'block';
    botao.textContent = 'Gerar novamente';
  } catch (erro) {
    alerta.className = 'alerta erro-geral';
    alerta.textContent = erro instanceof TypeError ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
    botao.textContent = 'Gerar resumo executivo (IA)';
  } finally {
    botao.disabled = false;
  }
}
document.getElementById('btn-resumo-ia').addEventListener('click', gerarResumo);

async function carregar() {
  const alerta = document.getElementById('alerta-rel');
  try {
    const { ok, dados } = await api(`/auditorias/${encodeURIComponent(ID || '0')}/relatorio`);
    if (!ok) throw new Error(dados.erro || 'Não foi possível gerar o relatório.');
    const a = dados.auditoria;
    const i = a.indicadores;
    document.getElementById('rel-gerado').textContent = `Gerado em ${formatarDataHora(dados.gerado_em)} (horário de Fortaleza)`;
    document.getElementById('rel-titulo').textContent = a.titulo;
    document.getElementById('rel-ficha').innerHTML = `
      <div><b>Órgão</b>${esc(a.orgao_nome)} (${esc(a.orgao_tipo)})</div>
      <div><b>Estado</b>${esc(a.status)}</div>
      <div><b>Responsável</b>${esc(a.responsavel_nome)}</div>
      <div><b>Período</b>${esc(formatarDiaIso(a.periodo_inicio))} a ${esc(formatarDiaIso(a.periodo_fim))}</div>
      <div style="grid-column:1/-1;"><b>Escopo</b>${esc(a.escopo)}</div>
      ${a.sem_achados_justificativa ? `<div style="grid-column:1/-1;"><b>Justificativa de "sem achados"</b>${esc(a.sem_achados_justificativa)}</div>` : ''}`;
    const s = i.por_severidade;
    document.getElementById('rel-cards').innerHTML = [
      cartao(i.total_achados, 'Achados'),
      cartao(`${s['Crítico']} / ${s['Alto']} / ${s['Médio']} / ${s['Baixo']}`, 'Crítico / Alto / Médio / Baixo'),
      cartao(i.percentual_resolvidos === null ? '—' : `${i.percentual_resolvidos}%`, 'Resolvidos'),
      cartao(i.atrasados, 'Atrasados'),
      cartao(i.risco_medio === null ? '—' : String(i.risco_medio).replace('.', ','), 'Risco médio'),
      cartao(i.planos_vencidos, 'Planos vencidos'),
    ].join('');
    document.getElementById('rel-vazio').style.display = a.achados.length ? 'none' : 'block';
    document.getElementById('rel-achados').innerHTML = a.achados.map((x) => `
      <tr><td>${esc(x.titulo)}</td><td>${esc(x.severidade)}</td><td>${esc(x.status)}</td>
        <td>${esc(formatarDiaIso(x.prazo_limite))}${x.situacao_prazo === 'Atrasado' ? ` (atrasado ${x.dias_atraso} dia(s))` : ''}</td>
        <td>${String(x.risco).replace('.', ',')}</td><td>${x.progresso.total ? `${x.progresso.concluidos}/${x.progresso.total}` : '—'}</td></tr>`).join('');
    document.getElementById('rel-rodape').textContent = 'Números calculados por consultas SQL no banco do SAAC.';
    document.getElementById('relatorio').style.display = 'block';
  } catch (erro) {
    alerta.className = 'alerta erro-geral';
    alerta.textContent = erro instanceof TypeError ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
  }
}

obterToken();
carregar().then(() => { if (new URLSearchParams(window.location.search).get('resumo') === '1') gerarResumo(); });
