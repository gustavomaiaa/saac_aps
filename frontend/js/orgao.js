// orgao.js — detalhe do órgão: índice de conformidade, achados abertos e linha do tempo (GET /orgaos/:id/detalhe)
document.getElementById('menu').innerHTML = montarMenu('orgaos.html');

const CLASSE_RISCO = { 'Baixo risco': 'badge-risco-baixo', 'Médio risco': 'badge-risco-medio', 'Alto risco': 'badge-risco-alto' };
const NOME_ENTIDADE = { achado: 'achado', plano: 'plano de ação', orgao: 'órgão' };
const VERBO = { criar: 'Criou', editar: 'Editou', excluir: 'Excluiu', restaurar: 'Desfez uma edição de' };

function mostrar({ orgao, indicadores: i, achados_abertos: abertos, linha_do_tempo: eventos }) {
  document.getElementById('orgao-nome').textContent = orgao.nome;
  document.getElementById('orgao-tipo').textContent = orgao.tipo;
  const cartao = (valor, rotulo) => `<div class="card-total"><span>${valor}</span><p>${rotulo}</p></div>`;
  document.getElementById('cards-orgao').innerHTML = `
    <div class="card-total"><span id="indice-orgao">${i.indice}</span><p>Índice de conformidade (0 a 100)
      <span class="badge ${CLASSE_RISCO[i.classificacao]}">${esc(i.classificacao)}</span></p></div>
    ${cartao(`${i.posicao}º`, 'Posição no ranking')}
    ${cartao(i.abertos, 'Achados abertos')}
    ${cartao(i.atrasados, 'Atrasados')}
    ${cartao(i.resolvidos, 'Implementados')}`;

  const c = i.componentes;
  document.getElementById('calculo-indice').textContent = `100 − ${c.penalidade_abertos} (achados abertos, pelo peso da severidade) `
    + `− ${c.penalidade_atrasos} (atrasos) − ${c.penalidade_reincidencia} (reincidência) + ${c.bonus_resolvidos} (resolvidos) = ${i.indice}`
    + ' (limitado entre 0 e 100).';

  document.getElementById('vazio-abertos').style.display = abertos.length ? 'none' : 'block';
  document.getElementById('tbody-abertos').innerHTML = abertos.map((a) => `
    <tr>
      <td><a href="achados.html?achado=${a.id}">${esc(a.titulo)}</a></td>
      <td>${esc(a.severidade)}</td><td>${esc(a.status)}</td>
      <td>${esc(formatarDiaIso(a.prazo_limite))}
        ${a.situacao_prazo === 'Atrasado' ? `<span class="badge badge-prazo-atrasado">Atrasado há ${a.dias_atraso} dia(s)</span>` : ''}</td>
      <td><span class="badge badge-risco">${String(a.risco).replace('.', ',')}</span></td>
    </tr>`).join('');

  document.getElementById('linha-tempo').innerHTML = eventos.length ? eventos.map((e) => `
    <li><b>${esc(e.usuario_nome)}</b> — ${VERBO[e.acao] || esc(e.acao)} ${NOME_ENTIDADE[e.entidade] || esc(e.entidade)}: ${esc(e.titulo)}
      ${e.status_depois ? `<br>Status: ${esc(e.status_antes)} → <b>${esc(e.status_depois)}</b>` : ''}
      ${e.motivo ? `<br>Justificativa: ${esc(e.motivo)}` : ''}
      <span class="detalhe">${esc(formatarDataHora(e.criado_em))}</span></li>`).join('') : '<li>Sem registros.</li>';
}

async function carregar() {
  const alerta = document.getElementById('alerta-orgao');
  try {
    const id = new URLSearchParams(window.location.search).get('id');
    const { ok, dados } = await api(`/orgaos/${encodeURIComponent(id || '0')}/detalhe`);
    if (!ok) throw new Error(dados.erro || 'Não foi possível carregar o órgão.');
    mostrar(dados);
    document.getElementById('detalhe-orgao').style.display = 'block';
  } catch (erro) {
    alerta.className = 'alerta erro-geral';
    alerta.textContent = erro instanceof TypeError ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
  } finally {
    document.getElementById('carregando-orgao').style.display = 'none';
  }
}

obterToken();
carregar();
