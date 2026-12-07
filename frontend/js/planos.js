// planos.js — CRUD de planos de ação dentro do detalhe do achado.
// Carregado antes de achados.js; usa os helpers de config.js.
let planosDoAchado = [];
let podeEditarPlanos = false;
let planosBloqueados = ''; // status do achado encerrado, quando for o motivo de não poder editar
let prazoSugerido = null; // { usoId, prazo } da última sugestão da IA

const CLASSE_STATUS_PLANO = { 'Pendente': 'badge-status-aberto', 'Em andamento': 'badge-status-analise', 'Concluído': 'badge-status-implementado' };

const idDoAchadoAberto = () => document.getElementById('achado-id').value;

function avisoPlanos(texto, tipo = 'erro-geral') {
  const alerta = document.getElementById('alerta-planos');
  alerta.className = texto ? `alerta ${tipo}` : 'alerta';
  alerta.textContent = texto || '';
}

function limparFormPlano() {
  ['plano-id', 'plano-versao', 'plano-descricao', 'plano-responsavel', 'plano-prazo'].forEach((id) => { document.getElementById(id).value = ''; });
  document.getElementById('plano-status').value = 'Pendente';
  document.getElementById('plano-form-titulo').textContent = 'Novo plano de ação';
  prazoSugerido = null;
  document.getElementById('prazo-ia').style.display = 'none';
}

function cartaoPlano(p) {
  const acoes = podeEditarPlanos ? `
    <div class="acoes-plano">
      <button type="button" class="btn btn-secundario btn-pequeno" data-plano-editar="${p.id}">Editar</button>
      <button type="button" class="btn btn-perigo btn-pequeno" data-plano-excluir="${p.id}">Excluir</button>
    </div>` : '';
  return `
    <div class="cartao-plano${p.vencido ? ' vencido' : ''}" data-plano="${p.id}">
      <p class="plano-texto">${esc(p.descricao)}</p>
      <p class="plano-meta"><span class="badge ${CLASSE_STATUS_PLANO[p.status] || 'badge-status'}">${esc(p.status)}</span>
        Responsável: <b>${esc(p.responsavel)}</b> · Prazo: <b>${esc(formatarDiaIso(p.prazo))}</b>
        ${p.vencido ? `<span class="badge badge-prazo-atrasado">Vencido há ${p.dias_atraso} dia(s)</span>` : ''}</p>
      ${acoes}
    </div>`;
}

// Progresso, aviso de achado encerrado e a sugestão (sem forçar) de concluir o achado
function mostrarResumoPlanos({ progresso, sugerir_implementado: sugerir }) {
  const alvo = document.getElementById('resumo-planos');
  let html = '';
  if (progresso.total) {
    html += `<div class="progresso"><div class="progresso-trilho"><div style="width:${progresso.percentual}%"></div></div>
      <span>${progresso.concluidos} de ${progresso.total} plano(s) concluído(s) (${progresso.percentual}%)</span></div>`;
  }
  if (planosBloqueados) {
    html += `<p class="ajuda">Achado "${esc(planosBloqueados)}": reabra-o (aba Dados) para alterar os planos.</p>`;
  }
  if (sugerir && podeEditarPlanos) {
    const emAnalise = statusOriginal === 'Em análise';
    const destino = emAnalise ? 'Implementado' : 'Em análise';
    html += `<div class="sugestao">Todos os planos foram concluídos. ${emAnalise ? 'Deseja encerrar o achado?'
      : 'Para marcar como Implementado, o achado precisa antes passar por Em análise.'}
      <button type="button" class="btn btn-principal btn-pequeno" id="btn-avancar-status" data-destino="${destino}">Mover para ${destino}</button></div>`;
  }
  alvo.innerHTML = html;
  const botao = document.getElementById('btn-avancar-status');
  if (botao) botao.addEventListener('click', () => { botao.disabled = true; avancarStatus(botao.dataset.destino); });
}

async function carregarPlanos() {
  const id = idDoAchadoAberto();
  const lista = document.getElementById('lista-planos');
  document.getElementById('form-plano').style.display = podeEditarPlanos ? 'block' : 'none';
  if (!id) return;
  lista.innerHTML = '<div class="vazio">Carregando...</div>';
  try {
    const { ok, dados } = await api(`/achados/${id}/planos`);
    if (!ok) throw new Error(dados.erro);
    planosDoAchado = dados.planos;
    mostrarResumoPlanos(dados);
    lista.innerHTML = dados.planos.length ? dados.planos.map(cartaoPlano).join('') : '<div class="vazio">Nenhum plano de ação cadastrado.</div>';
    lista.querySelectorAll('[data-plano-editar]').forEach((b) => b.addEventListener('click', () => editarPlano(b.dataset.planoEditar)));
    lista.querySelectorAll('[data-plano-excluir]').forEach((b) => b.addEventListener('click', () => excluirPlano(b)));
  } catch (e) {
    lista.innerHTML = '<div class="vazio">Não foi possível carregar os planos de ação.</div>';
  }
}

function editarPlano(id) {
  const p = planosDoAchado.find((x) => String(x.id) === String(id));
  if (!p) return;
  avisoPlanos('');
  document.getElementById('plano-form-titulo').textContent = 'Editar plano de ação';
  document.getElementById('plano-id').value = p.id;
  document.getElementById('plano-versao').value = p.versao;
  document.getElementById('plano-descricao').value = p.descricao;
  document.getElementById('plano-responsavel').value = p.responsavel;
  document.getElementById('plano-prazo').value = p.prazo;
  document.getElementById('plano-status').value = p.status;
  document.getElementById('plano-descricao').focus();
}

// Exclusão em dois cliques (sem janela de confirmação do navegador)
async function excluirPlano(botao) {
  if (botao.dataset.confirmar !== '1') {
    botao.dataset.confirmar = '1';
    botao.textContent = 'Confirmar exclusão';
    return;
  }
  botao.disabled = true;
  try {
    const { ok, dados } = await api(`/planos/${botao.dataset.planoExcluir}`, { method: 'DELETE' });
    if (!ok) { avisoPlanos(dados.erro || 'Não foi possível excluir o plano.'); return; }
    avisoPlanos(dados.mensagem, 'sucesso');
    limparFormPlano();
    await carregarPlanos();
    await atualizarAposPlanos();
  } catch (e) {
    avisoPlanos('Erro de conexão com o servidor.');
  }
}

// Progresso e risco mudam junto com os planos
async function atualizarAposPlanos() {
  await atualizarSituacao(idDoAchadoAberto());
  carregarAchados();
}

// --- IA local: prazo sugerido (validado pelo servidor contra o SLA) ---
document.getElementById('btn-sugerir-prazo').addEventListener('click', async () => {
  const caixa = document.getElementById('prazo-ia');
  const botao = document.getElementById('btn-sugerir-prazo');
  const descricao = document.getElementById('plano-descricao').value.trim();
  caixa.style.display = 'block';
  if (descricao.length < 5) { caixa.textContent = 'Escreva a descrição do plano antes de pedir um prazo.'; return; }
  botao.disabled = true;
  caixa.textContent = '⏳ Consultando a IA local...';
  try {
    const { ok, dados } = await api('/ia/prazo-plano', { method: 'POST', body: JSON.stringify({ achado_id: idDoAchadoAberto(), descricao }) });
    if (!ok) { caixa.textContent = dados.erro || 'Não foi possível sugerir o prazo.'; return; }
    document.getElementById('plano-prazo').value = dados.prazo;
    prazoSugerido = dados.origem === 'ia' ? { usoId: dados.uso_id, prazo: dados.prazo } : null;
    caixa.innerHTML = `<p class="ia-aviso">⚠️ ${esc(dados.aviso)}</p>
      <p class="ia-meta">${esc(formatarDiaIso(dados.prazo))} (${dados.dias} dia(s)) · Modelo: ${esc(dados.modelo)}</p>`;
  } catch (e) {
    caixa.textContent = 'Erro de conexão com o servidor. Informe o prazo manualmente.';
  } finally {
    botao.disabled = false;
  }
});

// Usado pelo botão "Salvar como plano de ação" da recomendação da IA: o texto vem preenchido e editável
function abrirPlanoComTexto(texto) {
  limparFormPlano();
  document.getElementById('plano-descricao').value = texto.slice(0, 2000);
  avisoPlanos('Texto da recomendação copiado. Revise, informe o responsável e o prazo e salve o plano.', 'sucesso');
  document.getElementById('plano-responsavel').focus();
}

document.getElementById('btn-limpar-plano').addEventListener('click', () => { limparFormPlano(); avisoPlanos(''); });

document.getElementById('form-plano').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('plano-id').value;
  const corpo = {
    descricao: document.getElementById('plano-descricao').value.trim(),
    responsavel: document.getElementById('plano-responsavel').value.trim(),
    prazo: document.getElementById('plano-prazo').value,
    status: document.getElementById('plano-status').value,
  };
  if (corpo.descricao.length < 5 || corpo.responsavel.length < 3 || !corpo.prazo) {
    avisoPlanos('Informe a descrição (mín. 5 caracteres), o responsável (mín. 3) e o prazo.');
    return;
  }
  if (id) corpo.versao = Number(document.getElementById('plano-versao').value);
  const botao = document.getElementById('btn-salvar-plano');
  botao.disabled = true;
  try {
    const { ok, dados } = await api(id ? `/planos/${id}` : `/achados/${idDoAchadoAberto()}/planos`, {
      method: id ? 'PUT' : 'POST', body: JSON.stringify(corpo),
    });
    if (!ok) {
      avisoPlanos(dados.erro || 'Não foi possível salvar o plano.');
      if (dados.versao_atual) await carregarPlanos();
      return;
    }
    if (prazoSugerido) {
      const resultado = prazoSugerido.prazo === corpo.prazo ? 'aceita' : 'descartada';
      api(`/ia/uso/${prazoSugerido.usoId}/resultado`, { method: 'POST', body: JSON.stringify({ resultado }) }).catch(() => {});
    }
    limparFormPlano();
    avisoPlanos(dados.mensagem, 'sucesso');
    await carregarPlanos();
    await atualizarAposPlanos();
  } catch (erro) {
    avisoPlanos('Erro de conexão com o servidor.');
  } finally {
    botao.disabled = false;
  }
});
