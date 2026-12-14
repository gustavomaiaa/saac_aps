// auditoria.js — detalhe da Auditoria: indicadores, achados vinculados, mudança de estado, linha do tempo, CSV e relatório
document.getElementById('menu').innerHTML = montarMenu('auditorias.html');

const ID = new URLSearchParams(window.location.search).get('id');
let auditoria = null;
let estadoDestino = null;

const CLASSE_SEV = { 'Crítico': 'badge-critico', 'Alto': 'badge-alto', 'Médio': 'badge-medio', 'Baixo': 'badge-baixo' };
const CLASSE_STATUS = {
  'Em aberto': 'badge-status-aberto', 'Em análise': 'badge-status-analise', 'Implementado': 'badge-status-implementado', 'Rejeitado': 'badge-status-rejeitado',
};
const ENCERRADA = (s) => s === 'Concluída' || s === 'Cancelada';
const ROTULO_BOTAO = { 'Em execução': 'Iniciar execução', 'Concluída': 'Concluir auditoria', 'Cancelada': 'Cancelar auditoria' };

const cartao = (valor, rotulo, extra = '') => `<div class="card-total ${extra}"><span>${valor}</span><p>${rotulo}</p></div>`;
const mostrarAlerta = (texto) => { const el = document.getElementById('alerta-aud'); el.className = texto ? 'alerta erro-geral' : 'alerta'; el.textContent = texto || ''; };

function descreverEvento(e) {
  const quem = `<b>${esc(e.usuario_nome)}</b>`;
  if (e.entidade === 'auditoria') {
    const status = e.mudancas.find((m) => m.campo === 'status');
    const vinculo = e.mudancas.find((m) => m.campo === 'achado_vinculado');
    if (e.acao === 'criar') return `${quem} criou a auditoria.`;
    if (e.acao === 'excluir') return `${quem} excluiu a auditoria (achados desvinculados).`;
    if (status) return `${quem} mudou o estado: ${esc(status.antes)} → <b>${esc(status.depois)}</b>.`;
    if (vinculo) return vinculo.depois ? `${quem} vinculou o achado #${esc(vinculo.depois)}.` : `${quem} desvinculou o achado #${esc(vinculo.antes)}.`;
    return `${quem} editou os dados da auditoria (${e.mudancas.map((m) => esc(m.campo)).join(', ') || 'sem mudanças'}).`;
  }
  const acao = { criar: 'criou', editar: 'editou', excluir: 'excluiu', restaurar: 'desfez uma edição de' }[e.acao] || esc(e.acao);
  const titulo = (e.depois && e.depois.titulo) || (e.antes && e.antes.titulo) || `#${e.entidade_id}`;
  return `${quem} ${acao} o achado ${esc(titulo)}.`;
}

function mostrar(a) {
  auditoria = a;
  document.getElementById('aud-titulo').textContent = a.titulo;
  document.getElementById('aud-subtitulo').innerHTML = `<span class="badge ${classeStatusAuditoria(a.status)}">${esc(a.status)}</span> `
    + `${esc(a.orgao_nome)} · ${esc(formatarDiaIso(a.periodo_inicio))} a ${esc(formatarDiaIso(a.periodo_fim))}`;
  document.getElementById('ficha').innerHTML = `
    <div><b>Órgão</b><a href="orgao.html?id=${a.orgao_id}">${esc(a.orgao_nome)}</a> (${esc(a.orgao_tipo)})</div>
    <div><b>Responsável</b>${esc(a.responsavel_nome)}</div>
    <div><b>Período</b>${esc(formatarDiaIso(a.periodo_inicio))} a ${esc(formatarDiaIso(a.periodo_fim))}</div>
    <div><b>Criada em</b>${esc(formatarDataHora(a.criado_em))}</div>
    <div style="grid-column:1/-1;"><b>Escopo</b>${esc(a.escopo)}</div>`;
  document.getElementById('ficha-sem-achados').textContent = a.sem_achados_justificativa
    ? `Justificativa de "sem achados": ${a.sem_achados_justificativa}` : '';
  document.getElementById('btn-editar').href = `auditorias.html?editar=${a.id}`;
  document.getElementById('btn-relatorio').href = `auditoria-relatorio.html?id=${a.id}`;
  document.getElementById('btn-relatorio-ia').href = `auditoria-relatorio.html?id=${a.id}&resumo=1`;
  document.getElementById('btn-relatorio-ia').style.display = '';
  document.getElementById('btn-importar').href = `importar.html?auditoria_id=${a.id}`;
  document.getElementById('btn-importar').style.display = ENCERRADA(a.status) ? 'none' : '';

  const i = a.indicadores;
  const sev = i.por_severidade;
  document.getElementById('cards-aud').innerHTML = [
    cartao(i.total_achados, 'Achados'),
    cartao(`${sev['Crítico']} / ${sev['Alto']} / ${sev['Médio']} / ${sev['Baixo']}`, 'Crítico / Alto / Médio / Baixo'),
    cartao(i.percentual_resolvidos === null ? '—' : `${i.percentual_resolvidos}%`, 'Resolvidos (Implementados)'),
    cartao(i.atrasados, 'Atrasados'),
    cartao(i.risco_medio === null ? '—' : String(i.risco_medio).replace('.', ','), 'Risco médio'),
    cartao(i.planos_vencidos, 'Planos vencidos'),
  ].join('');

  // Botões de estado: só as transições que o servidor permite para o perfil de quem está logado
  document.getElementById('botoes-estado').innerHTML = a.transicoes_permitidas.map((destino) => {
    const reabrir = ENCERRADA(a.status);
    const rotulo = reabrir ? 'Reabrir (administrador)' : ROTULO_BOTAO[destino];
    return `<button class="btn ${destino === 'Cancelada' ? 'btn-perigo' : 'btn-principal'} btn-pequeno" data-destino="${esc(destino)}">${esc(rotulo)}</button>`;
  }).join('') || '<span class="ajuda">Estado final: apenas um administrador pode reabrir.</span>';
  document.querySelectorAll('[data-destino]').forEach((b) => b.addEventListener('click', () => abrirEstado(b.dataset.destino)));
  document.getElementById('btn-vincular').style.display = ENCERRADA(a.status) ? 'none' : '';

  document.getElementById('vazio-achados').style.display = a.achados.length ? 'none' : 'block';
  document.getElementById('tbody-achados').innerHTML = a.achados.map((x) => `
    <tr>
      <td><a href="achados.html?achado=${x.id}">${esc(x.titulo)}</a></td>
      <td><span class="badge ${CLASSE_SEV[x.severidade] || ''}">${esc(x.severidade)}</span></td>
      <td><span class="badge ${CLASSE_STATUS[x.status] || 'badge-status'}">${esc(x.status)}</span></td>
      <td>${esc(formatarDiaIso(x.prazo_limite))}${x.situacao_prazo === 'Atrasado' ? ` <span class="badge badge-prazo-atrasado">Atrasado há ${x.dias_atraso} dia(s)</span>` : ''}</td>
      <td><span class="badge badge-risco">${String(x.risco).replace('.', ',')}</span></td>
      <td>${x.progresso.total ? `${x.progresso.concluidos}/${x.progresso.total}` : '—'}</td>
      <td class="acoes">${ENCERRADA(a.status) ? '' : `<button class="btn btn-secundario btn-pequeno" data-desvincular="${x.id}">Desvincular</button>`}</td>
    </tr>`).join('');
  document.querySelectorAll('[data-desvincular]').forEach((b) => b.addEventListener('click', () => desvincular(b.dataset.desvincular)));

  document.getElementById('linha-tempo').innerHTML = a.linha_do_tempo.length ? a.linha_do_tempo.map((e) => `
    <li>${descreverEvento(e)}${e.motivo ? `<br>Motivo: ${esc(e.motivo)}` : ''}
      <span class="detalhe">${esc(formatarDataHora(e.criado_em))}</span></li>`).join('') : '<li>Sem registros.</li>';
}

async function carregar() {
  try {
    const { ok, dados } = await api(`/auditorias/${encodeURIComponent(ID || '0')}`);
    if (!ok) throw new Error(dados.erro || 'Não foi possível carregar a auditoria.');
    mostrar(dados.auditoria);
    document.getElementById('detalhe-aud').style.display = 'block';
  } catch (erro) {
    mostrarAlerta(erro instanceof TypeError ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message);
  } finally {
    document.getElementById('carregando-aud').style.display = 'none';
  }
}

// --- Mudança de estado ---
function abrirEstado(destino) {
  estadoDestino = destino;
  const reabrir = ENCERRADA(auditoria.status);
  document.getElementById('estado-titulo').textContent = reabrir ? 'Reabrir auditoria' : `${auditoria.status} → ${destino}`;
  document.getElementById('estado-texto').textContent = reabrir
    ? 'A auditoria voltará para "Em execução". Informe o motivo da reabertura.'
    : destino === 'Cancelada' ? 'O cancelamento é definitivo (só um administrador pode reabrir). Informe a justificativa.'
      : destino === 'Concluída' ? 'Para concluir, a auditoria precisa ter achados vinculados e nenhum achado Crítico "Em aberto" sem plano de ação.' : '';
  const pedeMotivo = destino === 'Cancelada' || reabrir;
  document.getElementById('bloco-motivo').style.display = pedeMotivo ? 'block' : 'none';
  document.getElementById('rotulo-motivo').textContent = reabrir ? 'Motivo da reabertura' : 'Justificativa do cancelamento';
  document.getElementById('estado-motivo').value = '';
  const semAchados = destino === 'Concluída' && auditoria.indicadores.total_achados === 0;
  document.getElementById('bloco-sem-achados').style.display = semAchados ? 'block' : 'none';
  document.getElementById('estado-sem-achados').value = auditoria.sem_achados_justificativa || '';
  document.getElementById('alerta-estado').className = 'alerta';
  document.getElementById('alerta-estado').textContent = '';
  document.getElementById('overlay-estado').classList.add('aberto');
}

document.getElementById('btn-cancelar-estado').addEventListener('click', () => document.getElementById('overlay-estado').classList.remove('aberto'));
document.getElementById('btn-confirmar-estado').addEventListener('click', async () => {
  const alerta = document.getElementById('alerta-estado');
  const btn = document.getElementById('btn-confirmar-estado');
  btn.disabled = true;
  try {
    const corpo = {
      titulo: auditoria.titulo, escopo: auditoria.escopo, periodo_inicio: auditoria.periodo_inicio, periodo_fim: auditoria.periodo_fim,
      orgao_id: auditoria.orgao_id, responsavel_id: auditoria.responsavel_id, versao: auditoria.versao, status: estadoDestino,
    };
    if (document.getElementById('bloco-motivo').style.display === 'block') corpo.motivo = document.getElementById('estado-motivo').value.trim();
    if (document.getElementById('bloco-sem-achados').style.display === 'block') corpo.sem_achados_justificativa = document.getElementById('estado-sem-achados').value.trim();
    const r = await api(`/auditorias/${auditoria.id}`, { method: 'PUT', body: JSON.stringify(corpo) });
    if (!r.ok || !r.dados.sucesso) {
      alerta.className = 'alerta erro-geral';
      alerta.textContent = r.dados.erro || 'Não foi possível mudar o estado.';
      if (r.status === 409 && r.dados.auditoria) mostrar(r.dados.auditoria);
      return;
    }
    document.getElementById('overlay-estado').classList.remove('aberto');
    mostrar(r.dados.auditoria);
  } catch (erro) {
    alerta.className = 'alerta erro-geral';
    alerta.textContent = 'Erro de conexão com o servidor.';
    console.error(erro);
  } finally {
    btn.disabled = false;
  }
});

// --- Vincular / desvincular achados ---
async function desvincular(achadoId) {
  const r = await api(`/auditorias/${auditoria.id}/achados/${achadoId}`, { method: 'DELETE' });
  if (!r.ok) { mostrarAlerta(r.dados.erro || 'Não foi possível desvincular.'); return; }
  mostrarAlerta('');
  mostrar(r.dados.auditoria);
}

document.getElementById('btn-vincular').addEventListener('click', async () => {
  const alerta = document.getElementById('alerta-vincular');
  alerta.className = 'alerta';
  alerta.textContent = '';
  const lista = document.getElementById('lista-vinculo');
  lista.textContent = 'Carregando...';
  document.getElementById('overlay-vincular').classList.add('aberto');
  const { ok, dados } = await api(`/achados?orgao_id=${auditoria.orgao_id}&auditoria_id=sem&limite=100&ordem=risco`);
  if (!ok) { lista.textContent = dados.erro || 'Não foi possível carregar os achados.'; return; }
  lista.innerHTML = dados.dados.length ? dados.dados.map((x) => `
    <label><input type="checkbox" value="${x.id}" /> <span class="badge ${CLASSE_SEV[x.severidade] || ''}">${esc(x.severidade)}</span> ${esc(x.titulo)}</label>`).join('')
    : '<span class="ajuda">Nenhum achado disponível deste órgão.</span>';
});
document.getElementById('btn-cancelar-vincular').addEventListener('click', () => document.getElementById('overlay-vincular').classList.remove('aberto'));
document.getElementById('btn-confirmar-vincular').addEventListener('click', async () => {
  const ids = [...document.querySelectorAll('#lista-vinculo input:checked')].map((c) => Number(c.value));
  const alerta = document.getElementById('alerta-vincular');
  if (!ids.length) { alerta.className = 'alerta erro-geral'; alerta.textContent = 'Marque ao menos um achado.'; return; }
  const r = await api(`/auditorias/${auditoria.id}/achados`, { method: 'POST', body: JSON.stringify({ achado_ids: ids }) });
  if (!r.ok) { alerta.className = 'alerta erro-geral'; alerta.textContent = r.dados.erro || 'Não foi possível vincular.'; return; }
  document.getElementById('overlay-vincular').classList.remove('aberto');
  mostrarAlerta('');
  mostrar(r.dados.auditoria);
});

// --- CSV (precisa do token, então baixa via fetch) ---
document.getElementById('btn-csv').addEventListener('click', async () => {
  try {
    const resposta = await fetch(`${API_URL}/auditorias/${encodeURIComponent(ID)}/exportar.csv`, { headers: headersAutenticados() });
    if (!resposta.ok) throw new Error('Falha ao exportar');
    const url = URL.createObjectURL(await resposta.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditoria-${ID}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (erro) {
    console.error(erro);
    mostrarAlerta('Não foi possível exportar o CSV.');
  }
});

obterToken();
carregar();
