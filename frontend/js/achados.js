// achados.js — CRUD de Achados (listar com filtros, criar, editar, excluir)
let achadoParaExcluir = null;
let usuarioAtual = usuarioLogado();

// Só o criador do achado ou um administrador pode editar/excluir (o servidor também valida)
function podeModificar(achado) {
  return !!usuarioAtual && (usuarioAtual.perfil === 'admin' || usuarioAtual.id === achado.criado_por_id);
}
let cacheOrgaos = [];
let cacheAuditorias = [];

// Status que ainda aceitam alterações nos planos (o servidor é quem valida as regras)
const STATUS_ABERTOS = ['Em aberto', 'Em análise'];
let statusOriginal = 'Em aberto'; // status gravado do achado aberto no formulário

const tbody = document.getElementById('tbody-achados');
const vazio = document.getElementById('vazio-achados');
const overlayForm = document.getElementById('overlay-form');
const overlayExcluir = document.getElementById('overlay-excluir');
const formAchado = document.getElementById('form-achado');
const formTitulo = document.getElementById('form-titulo');
const alertaForm = document.getElementById('alerta-form');

function classeBadgeSeveridade(severidade) {
  return { 'Crítico': 'badge-critico', 'Alto': 'badge-alto', 'Médio': 'badge-medio', 'Baixo': 'badge-baixo' }[severidade] || '';
}
function classeBadgeStatus(status) {
  return {
    'Em aberto': 'badge-status-aberto', 'Em análise': 'badge-status-analise',
    'Implementado': 'badge-status-implementado', 'Rejeitado': 'badge-status-rejeitado',
  }[status] || 'badge-status';
}

const CLASSE_PRAZO = { 'No prazo': 'badge-prazo-ok', 'Vence em até 7 dias': 'badge-prazo-vence', 'Atrasado': 'badge-prazo-atrasado' };

// Etiqueta do prazo: encerrados não têm indicador
function celulaPrazo(a) {
  const data = a.prazo_limite ? `<div class="detalhe">${esc(formatarDiaIso(a.prazo_limite))}</div>` : '';
  if (!a.situacao_prazo) return `<span class="detalhe">Encerrado</span>${data}`;
  const atraso = a.dias_atraso ? ` há ${a.dias_atraso} dia(s)` : '';
  return `<span class="badge ${CLASSE_PRAZO[a.situacao_prazo]}">${esc(a.situacao_prazo)}${atraso}</span>${data}`;
}
const etiquetaRisco = (risco) => (risco === null || risco === undefined ? '<span class="detalhe">—</span>'
  : `<span class="badge badge-risco" title="Pontuação de risco">${String(risco).replace('.', ',')}</span>`);
const textoProgresso = (p) => (p.total ? `${p.concluidos}/${p.total} (${p.percentual}%)` : '—');

async function carregarOrgaosSelects() {
  const { ok, dados } = await api('/orgaos');
  if (!ok) return;
  cacheOrgaos = dados.orgaos;
  const filtroOrgao = document.getElementById('filtro-orgao');
  const formOrgaoSelect = document.getElementById('achado-orgao');
  filtroOrgao.innerHTML = '<option value="">Todos</option>';
  formOrgaoSelect.innerHTML = '<option value="">Selecione...</option>';
  dados.orgaos.forEach((orgao) => {
    filtroOrgao.innerHTML += `<option value="${orgao.id}">${esc(orgao.nome)}</option>`;
    formOrgaoSelect.innerHTML += `<option value="${orgao.id}">${esc(orgao.nome)}</option>`;
  });
}

// Auditorias (Sprint VI): filtro da lista e campo do formulário (só as do órgão escolhido e ainda não encerradas)
async function carregarAuditoriasSelects() {
  const { ok, dados } = await api('/auditorias?limite=100');
  if (!ok) return;
  cacheAuditorias = dados.dados;
  const filtro = document.getElementById('filtro-auditoria');
  filtro.innerHTML = '<option value="">Todas</option><option value="sem">Sem auditoria</option>'
    + cacheAuditorias.map((a) => `<option value="${a.id}">${esc(a.titulo)}</option>`).join('');
}

function montarSelectAuditoria(orgaoId, selecionada) {
  const select = document.getElementById('achado-auditoria');
  const aceitas = cacheAuditorias.filter((a) => String(a.orgao_id) === String(orgaoId)
    && (!['Concluída', 'Cancelada'].includes(a.status) || String(a.id) === String(selecionada)));
  const atualForaDaLista = selecionada && !cacheAuditorias.some((a) => String(a.id) === String(selecionada));
  select.innerHTML = '<option value="">Sem auditoria</option>'
    + aceitas.map((a) => `<option value="${a.id}">${esc(a.titulo)} (${esc(a.status)})</option>`).join('')
    // nunca desvincular sem querer: se a auditoria atual não veio na lista (limite de 100), mantém uma opção para ela
    + (atualForaDaLista ? `<option value="${esc(selecionada)}">Auditoria atual (#${esc(selecionada)})</option>` : '');
  select.value = selecionada && select.querySelector(`option[value="${String(selecionada).replace(/"/g, '')}"]`) ? String(selecionada) : '';
}

let paginaAtual = 1;
let achadosDaPagina = [];

function parametrosFiltro() {
  const params = new URLSearchParams();
  const campos = { q: 'filtro-busca', orgao_id: 'filtro-orgao', severidade: 'filtro-severidade', status: 'filtro-status', auditoria_id: 'filtro-auditoria' };
  Object.entries(campos).forEach(([nome, id]) => {
    const valor = document.getElementById(id).value.trim();
    if (valor) params.set(nome, valor);
  });
  if (document.getElementById('filtro-ordem').value) params.set('ordem', document.getElementById('filtro-ordem').value);
  if (document.getElementById('filtro-atrasados').checked) params.set('atrasados', '1');
  return params;
}

async function carregarAchados() {
  const carregando = document.getElementById('carregando-achados');
  const paginacao = document.getElementById('paginacao');
  carregando.style.display = 'block';
  vazio.style.display = 'none';
  try {
    const params = parametrosFiltro();
    params.set('pagina', paginaAtual);
    params.set('limite', 10);

    const { ok, dados } = await api(`/achados?${params.toString()}`);
    if (!ok) throw new Error(dados.erro || 'Não foi possível carregar os achados.');

    paginaAtual = dados.pagina;
    achadosDaPagina = dados.dados;
    tbody.innerHTML = '';
    vazio.style.display = dados.dados.length === 0 ? 'block' : 'none';
    dados.dados.forEach((achado) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${esc(achado.titulo)}<div class="detalhe">por ${esc(achado.criado_por_nome)}</div></td><td>${esc(achado.orgao_nome)}</td>
        <td>${achado.auditoria_id ? `<a href="auditoria.html?id=${achado.auditoria_id}">${esc(achado.auditoria_titulo)}</a>` : '<span class="detalhe">—</span>'}</td>
        <td><span class="badge ${classeBadgeSeveridade(achado.severidade)}">${esc(achado.severidade)}</span></td>
        <td><span class="badge ${classeBadgeStatus(achado.status)}">${esc(achado.status)}</span></td>
        <td>${celulaPrazo(achado)}</td>
        <td>${etiquetaRisco(achado.risco)}</td>
        <td>${textoProgresso(achado.progresso)}</td>
        <td class="acoes">${podeModificar(achado) ? `
          <button class="btn btn-secundario btn-pequeno" data-editar="${achado.id}">Editar</button>
          <button class="btn btn-perigo btn-pequeno" data-excluir="${achado.id}" data-titulo="${esc(achado.titulo)}">Excluir</button>` : '<span class="sem-permissao" title="Apenas o criador do achado ou um administrador pode editar ou excluir">Somente leitura</span>'}
          <button class="btn btn-secundario btn-pequeno" data-planos="${achado.id}">Planos</button>
        </td>`;
      tbody.appendChild(tr);
    });
    document.querySelectorAll('[data-editar]').forEach((btn) => {
      btn.addEventListener('click', () => abrirFormEdicao(btn.dataset.editar, achadosDaPagina));
    });
    document.querySelectorAll('[data-excluir]').forEach((btn) => {
      btn.addEventListener('click', () => abrirConfirmacaoExclusao(btn.dataset.excluir, btn.dataset.titulo));
    });
    document.querySelectorAll('[data-planos]').forEach((btn) => {
      btn.addEventListener('click', () => { abrirFormEdicao(btn.dataset.planos, achadosDaPagina); abrirAba('planos'); });
    });

    paginacao.style.display = dados.total > 0 ? 'flex' : 'none';
    document.getElementById('info-pagina').textContent = `Página ${dados.pagina} de ${dados.paginas} — ${dados.total} achado(s)`;
    document.getElementById('btn-anterior').disabled = dados.pagina <= 1;
    document.getElementById('btn-proxima').disabled = dados.pagina >= dados.paginas;
  } catch (erro) {
    console.error('Erro ao carregar achados:', erro);
    tbody.innerHTML = '';
    paginacao.style.display = 'none';
    vazio.style.display = 'block';
    vazio.textContent = erro instanceof TypeError
      ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
  } finally {
    carregando.style.display = 'none';
  }
}

function limparFormulario() {
  document.getElementById('achado-id').value = '';
  document.getElementById('achado-versao').value = '';
  document.getElementById('achado-titulo').value = '';
  document.getElementById('achado-descricao').value = '';
  document.getElementById('achado-orgao').value = '';
  montarSelectAuditoria('', null);
  document.getElementById('achado-severidade').value = '';
  document.getElementById('achado-status').value = 'Em aberto';
  document.getElementById('achado-recomendacao').value = '';
  statusOriginal = 'Em aberto';
  document.getElementById('achado-motivo').value = '';
  document.getElementById('bloco-motivo').style.display = 'none';
  document.getElementById('situacao-achado').style.display = 'none';
  document.getElementById('ajuda-status').textContent = 'Um achado novo começa como Em aberto ou Em análise.';
  resetarIA();
  resetarSeveridadeIA();
  esconderParecidos();
  document.getElementById('bloco-historico').style.display = 'none';
  document.getElementById('erro-desfazer').textContent = '';
  document.getElementById('abas-achado').style.display = 'none';
  definirSomenteLeitura(false);
  podeEditarPlanos = false;
  limparFormPlano();
  avisoPlanos('');
  mostrarAba('dados');
  ['titulo', 'descricao', 'orgao', 'severidade'].forEach((c) => { document.getElementById(`erro-${c}`).textContent = ''; });
  alertaForm.className = 'alerta';
  alertaForm.textContent = '';
}

function abrirFormNovo() {
  limparFormulario();
  formTitulo.textContent = 'Novo Achado';
  overlayForm.classList.add('aberto');
}

function abrirFormEdicao(id, achados) {
  limparFormulario();
  const achado = achados.find((a) => String(a.id) === String(id));
  if (!achado) return;
  formTitulo.textContent = 'Editar Achado';
  document.getElementById('achado-id').value = achado.id;
  document.getElementById('achado-versao').value = achado.versao ?? '';
  document.getElementById('achado-titulo').value = achado.titulo;
  document.getElementById('achado-descricao').value = achado.descricao;
  document.getElementById('achado-orgao').value = achado.orgao_id;
  montarSelectAuditoria(achado.orgao_id, achado.auditoria_id);
  document.getElementById('achado-severidade').value = achado.severidade;
  document.getElementById('achado-status').value = achado.status;
  document.getElementById('achado-recomendacao').value = achado.recomendacao || '';
  document.getElementById('bloco-historico').style.display = 'block';
  document.getElementById('abas-achado').style.display = 'flex';
  carregarHistorico(achado.id);
  definirSomenteLeitura(!podeModificar(achado));
  if (!podeModificar(achado)) formTitulo.textContent = 'Achado (somente leitura)';
  aplicarSituacao(achado);
  atualizarSituacao(achado.id);
  overlayForm.classList.add('aberto');
}

// Atualiza o que depende do status gravado: planos editáveis, ajuda de transições e indicadores
function aplicarSituacao(a) {
  if (a.status !== statusOriginal) document.getElementById('achado-motivo').value = '';
  statusOriginal = a.status;
  podeEditarPlanos = podeModificar(a) && STATUS_ABERTOS.includes(a.status);
  planosBloqueados = podeModificar(a) && !STATUS_ABERTOS.includes(a.status) ? a.status : '';
  atualizarCampoMotivo();

  const caixa = document.getElementById('situacao-achado');
  caixa.style.display = a.progresso ? 'flex' : 'none';
  if (a.progresso) {
    caixa.innerHTML = `<span>Prazo: ${celulaPrazo(a)}</span><span>Risco: ${etiquetaRisco(a.risco)}</span>
      <span>Planos concluídos: <b>${textoProgresso(a.progresso)}</b></span>`;
  }
  if (a.transicoes_permitidas) {
    document.getElementById('ajuda-status').textContent = `De "${a.status}" é possível ir para: ${a.transicoes_permitidas.join(', ')}.`
      + (a.motivo_status ? ` Justificativa registrada: ${a.motivo_status}` : '');
  }
}

// O detalhe do servidor traz as transições permitidas e a justificativa atual
async function atualizarSituacao(id) {
  try {
    const { ok, dados } = await api(`/achados/${id}`);
    if (!ok || String(document.getElementById('achado-id').value) !== String(id)) return;
    aplicarSituacao(dados.achado); // a versão não é trocada aqui: o conflito de edição precisa continuar detectável
  } catch (e) { console.error(e); }
}

// A justificativa só aparece para rejeitar ou reabrir
function atualizarCampoMotivo() {
  const novo = document.getElementById('achado-status').value;
  const rejeitando = statusOriginal === 'Em análise' && novo === 'Rejeitado';
  const reabrindo = !STATUS_ABERTOS.includes(statusOriginal) && novo === 'Em análise';
  const exibir = !!document.getElementById('achado-id').value && (rejeitando || reabrindo);
  document.getElementById('bloco-motivo').style.display = exibir ? 'block' : 'none';
  document.getElementById('rotulo-motivo').textContent = reabrindo ? 'Motivo da reabertura' : 'Justificativa da rejeição';
}
document.getElementById('achado-status').addEventListener('change', atualizarCampoMotivo);

// Botão da sugestão "todos os planos concluídos": respeita a máquina de estados, um passo por clique
async function avancarStatus(destino) {
  const id = document.getElementById('achado-id').value;
  const { ok, dados } = await api(`/achados/${id}`);
  if (!ok) return avisoPlanos(dados.erro);
  const { titulo, descricao, severidade, orgao_id, versao } = dados.achado;
  const r = await api(`/achados/${id}`, { method: 'PUT', body: JSON.stringify({ titulo, descricao, severidade, orgao_id, status: destino, versao }) });
  if (!r.ok) return avisoPlanos(r.dados.erro);
  document.getElementById('achado-status').value = r.dados.achado.status;
  document.getElementById('achado-versao').value = r.dados.achado.versao;
  aplicarSituacao(r.dados.achado);
  carregarHistorico(id);
  carregarAchados();
  await carregarPlanos();
  return avisoPlanos(`Achado movido para "${destino}".`, 'sucesso');
}

// Quem não pode modificar o achado apenas consulta os dados e os planos (o servidor também bloqueia)
function definirSomenteLeitura(somenteLeitura) {
  formAchado.querySelectorAll('input, select, textarea, button').forEach((el) => {
    if (el.id !== 'btn-cancelar-form') el.disabled = somenteLeitura;
  });
}

function abrirConfirmacaoExclusao(id, titulo) {
  achadoParaExcluir = id;
  document.getElementById('titulo-achado-excluir').textContent = titulo;
  document.getElementById('alerta-excluir').className = 'alerta';
  document.getElementById('alerta-excluir').textContent = '';
  overlayExcluir.classList.add('aberto');
}

document.getElementById('btn-novo-achado').addEventListener('click', abrirFormNovo);
document.getElementById('btn-cancelar-form').addEventListener('click', () => overlayForm.classList.remove('aberto'));
document.getElementById('btn-cancelar-excluir').addEventListener('click', () => overlayExcluir.classList.remove('aberto'));
document.getElementById('btn-filtrar').addEventListener('click', () => { paginaAtual = 1; carregarAchados(); });
document.getElementById('filtro-busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') { paginaAtual = 1; carregarAchados(); } });
document.getElementById('btn-anterior').addEventListener('click', () => { paginaAtual -= 1; carregarAchados(); });
document.getElementById('btn-proxima').addEventListener('click', () => { paginaAtual += 1; carregarAchados(); });
document.getElementById('btn-limpar-filtro').addEventListener('click', () => {
  document.getElementById('filtro-orgao').value = '';
  document.getElementById('filtro-severidade').value = '';
  document.getElementById('filtro-status').value = '';
  document.getElementById('filtro-auditoria').value = '';
  document.getElementById('filtro-busca').value = '';
  document.getElementById('filtro-ordem').value = '';
  document.getElementById('filtro-atrasados').checked = false;
  paginaAtual = 1;
  carregarAchados();
});

formAchado.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('achado-id').value;
  const titulo = document.getElementById('achado-titulo').value.trim();
  const descricao = document.getElementById('achado-descricao').value.trim();
  const orgao_id = document.getElementById('achado-orgao').value;
  const severidade = document.getElementById('achado-severidade').value;
  const status = document.getElementById('achado-status').value;
  const recomendacao = document.getElementById('achado-recomendacao').value.trim();
  const auditoriaEscolhida = document.getElementById('achado-auditoria').value;

  let valido = true;
  ['titulo', 'descricao', 'orgao', 'severidade'].forEach((c) => { document.getElementById(`erro-${c}`).textContent = ''; });
  if (titulo.length < 5) { document.getElementById('erro-titulo').textContent = 'Informe pelo menos 5 caracteres.'; valido = false; }
  if (descricao.length < 5) { document.getElementById('erro-descricao').textContent = 'Descreva o achado com mais detalhes.'; valido = false; }
  if (!orgao_id) { document.getElementById('erro-orgao').textContent = 'Selecione um órgão.'; valido = false; }
  if (!severidade) { document.getElementById('erro-severidade').textContent = 'Selecione uma severidade.'; valido = false; }
  if (!valido) return;

  const btnSalvar = document.getElementById('btn-salvar-achado');
  btnSalvar.disabled = true;
  btnSalvar.textContent = 'Salvando...';

  try {
    const metodo = id ? 'PUT' : 'POST';
    // Na edição envia a versão que o usuário viu: se outra pessoa salvou antes, o servidor responde 409
    const versao = document.getElementById('achado-versao').value;
    const motivo = document.getElementById('bloco-motivo').style.display === 'block'
      ? document.getElementById('achado-motivo').value.trim() : undefined;
    const { ok, status: httpStatus, dados } = await api(id ? `/achados/${id}` : '/achados', {
      method: metodo,
      body: JSON.stringify({
        titulo, descricao, orgao_id, severidade, status, recomendacao, motivo, ...(id && versao ? { versao: Number(versao) } : {}),
        // edição: vazio desvincula (null); criação: só envia quando escolhida
        ...(auditoriaEscolhida ? { auditoria_id: Number(auditoriaEscolhida) } : (id ? { auditoria_id: null } : {})),
      }),
    });
    if (httpStatus === 409 && dados.versao_atual) {
      mostrarConflito(dados);
      return;
    }
    if (!ok || !dados.sucesso) {
      alertaForm.className = 'alerta erro-geral';
      alertaForm.textContent = dados.erro || 'Não foi possível salvar o achado.';
      return;
    }
    overlayForm.classList.remove('aberto');
    carregarAchados();
  } catch (erro) {
    alertaForm.className = 'alerta erro-geral';
    alertaForm.textContent = 'Erro de conexão com o servidor.';
    console.error(erro);
  } finally {
    btnSalvar.disabled = false;
    btnSalvar.textContent = 'Salvar';
  }
});

document.getElementById('btn-confirmar-excluir').addEventListener('click', async () => {
  const btn = document.getElementById('btn-confirmar-excluir');
  btn.disabled = true;
  btn.textContent = 'Excluindo...';
  try {
    const { ok, dados } = await api(`/achados/${achadoParaExcluir}`, { method: 'DELETE' });
    if (!ok || !dados.sucesso) {
      const alertaExcluir = document.getElementById('alerta-excluir');
      alertaExcluir.className = 'alerta erro-geral';
      alertaExcluir.textContent = dados.erro || 'Não foi possível excluir o achado.';
      return;
    }
    overlayExcluir.classList.remove('aberto');
    carregarAchados();
  } catch (erro) {
    console.error(erro);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Excluir';
  }
});

// --- IA local: severidade sugerida ---
let usoSevAtual = null;
let severidadeAntesDaIA = '';

function resetarSeveridadeIA() {
  usoSevAtual = null;
  ['sev-box', 'sev-carregando', 'sev-erro', 'sev-resultado', 'sev-decisao'].forEach((id) => { document.getElementById(id).style.display = 'none'; });
  document.getElementById('sev-acoes').style.display = 'flex';
  document.getElementById('btn-sugerir-sev').disabled = false;
}

document.getElementById('btn-sugerir-sev').addEventListener('click', async () => {
  const titulo = document.getElementById('achado-titulo').value.trim();
  const descricao = document.getElementById('achado-descricao').value.trim();
  const erroEl = document.getElementById('sev-erro');
  const btn = document.getElementById('btn-sugerir-sev');
  resetarSeveridadeIA();
  document.getElementById('sev-box').style.display = 'block';
  if (!titulo || !descricao) {
    erroEl.style.display = 'block';
    erroEl.textContent = 'Preencha título e descrição antes de pedir a sugestão.';
    return;
  }
  btn.disabled = true;
  document.getElementById('sev-carregando').style.display = 'block';
  try {
    const { ok, dados } = await api('/ia/severidade', { method: 'POST', body: JSON.stringify({ titulo, descricao, ...(document.getElementById('achado-id').value ? { achado_id: Number(document.getElementById('achado-id').value) } : {}) }) });
    document.getElementById('sev-carregando').style.display = 'none';
    if (!ok) {
      erroEl.style.display = 'block';
      erroEl.textContent = dados.erro || 'Não foi possível sugerir a severidade.';
      return;
    }
    const campo = document.getElementById('achado-severidade');
    severidadeAntesDaIA = campo.value;
    campo.value = dados.severidade; // sugestão: o usuário confirma (Aceitar) ou descarta
    usoSevAtual = dados.uso_id;
    document.getElementById('sev-valor').textContent = dados.severidade;
    document.getElementById('sev-justificativa').textContent = dados.justificativa;
    document.getElementById('sev-meta').textContent = `Modelo: ${dados.modelo} · Tempo de resposta: ${(dados.tempo_ms / 1000).toFixed(1)}s · Base: título e descrição informados`;
    mostrarEvidenciasSeveridade(dados);
    document.getElementById('sev-resultado').style.display = 'block';
  } catch (e) {
    document.getElementById('sev-carregando').style.display = 'none';
    erroEl.style.display = 'block';
    erroEl.textContent = 'Erro de conexão com o servidor. O restante do formulário continua funcionando.';
  } finally {
    btn.disabled = false;
  }
});

// Híbrido (Sprint VI): confiança final, alerta de divergência e achados parecidos usados como evidência
const ROTULO_CONFIANCA = { alta: 'Confiança ALTA (a IA e os achados parecidos concordam)', media: 'Confiança MÉDIA', baixa: 'Confiança BAIXA (a IA e os achados parecidos divergem)' };
function mostrarEvidenciasSeveridade(dados) {
  // Modo "llm" (padrão): a severidade vem só do modelo; os achados parecidos são apoio e não geram confiança nem alerta
  const modoLlm = dados.modo_configurado === 'llm';
  const conf = document.getElementById('sev-confianca');
  conf.textContent = modoLlm ? 'Sugestão do modelo (sem cálculo de confiança): confira os achados parecidos abaixo como apoio.' : (ROTULO_CONFIANCA[dados.confianca] || '');
  conf.className = `sev-confianca sev-confianca-${modoLlm ? 'media' : (dados.confianca || 'media')}`;
  document.querySelector('#sev-evidencias-box summary').textContent = modoLlm ? 'Achados parecidos (apoio)' : 'Achados parecidos já classificados (evidências)';
  const alerta = document.getElementById('sev-alerta');
  const texto = dados.alerta || dados.aviso_base || '';
  alerta.style.display = texto ? 'block' : 'none';
  alerta.textContent = texto ? `⚠️ ${texto}` : '';
  const evidencias = dados.evidencias || [];
  document.getElementById('sev-evidencias-box').style.display = evidencias.length ? 'block' : 'none';
  document.getElementById('sev-evidencias').innerHTML = evidencias.map((e) => `
    <li><a href="achados.html?achado=${e.id}" target="_blank" rel="noopener">${esc(e.titulo)}</a> — <b>${esc(e.severidade)}</b> · ${e.percentual}% parecido</li>`).join('');
}

function decidirSeveridade(resultado) {
  if (usoSevAtual) api(`/ia/uso/${usoSevAtual}/resultado`, { method: 'POST', body: JSON.stringify({ resultado }) }).catch(() => {});
  usoSevAtual = null;
  document.getElementById('sev-acoes').style.display = 'none';
  const decisao = document.getElementById('sev-decisao');
  decisao.style.display = 'block';
  if (resultado === 'descartada') {
    document.getElementById('achado-severidade').value = severidadeAntesDaIA;
    decisao.textContent = 'Sugestão descartada.';
  } else {
    decisao.textContent = 'Sugestão aceita. Revise e salve o achado.';
  }
}
document.getElementById('btn-sev-aceitar').addEventListener('click', () => decidirSeveridade('aceita'));
document.getElementById('btn-sev-descartar').addEventListener('click', () => decidirSeveridade('descartada'));

// --- IA local: achados parecidos (embeddings). Falhas são silenciosas: o formulário segue normal. ---
let temporizadorParecidos = null;
let sequenciaParecidos = 0;

function esconderParecidos() {
  sequenciaParecidos += 1; // ignora respostas em andamento
  clearTimeout(temporizadorParecidos);
  document.getElementById('parecidos-box').style.display = 'none';
}

async function buscarParecidos() {
  const titulo = document.getElementById('achado-titulo').value.trim();
  const descricao = document.getElementById('achado-descricao').value.trim();
  const orgaoId = document.getElementById('achado-orgao').value;
  if (document.getElementById('achado-id').value || titulo.length < 5 || descricao.length < 15) return esconderParecidos();
  const minhaVez = ++sequenciaParecidos;
  try {
    const params = new URLSearchParams({ titulo, descricao });
    if (orgaoId) params.set('orgao_id', orgaoId);
    const { ok, status, dados } = await api(`/ia/semelhantes?${params.toString()}`);
    if (minhaVez !== sequenciaParecidos) return; // resposta antiga
    if (status === 429) { // limite de consultas atingido: avisa com clareza (o formulário continua funcionando)
      document.getElementById('parecidos-alerta').style.display = 'none';
      document.getElementById('parecidos-lista').innerHTML = `<li>${esc(dados.erro || 'Limite de consultas atingido. Tente novamente em instantes.')}</li>`;
      document.getElementById('parecidos-box').style.display = 'block';
      return;
    }
    if (!ok || !dados.semelhantes || dados.semelhantes.length === 0) {
      document.getElementById('parecidos-box').style.display = 'none';
      return;
    }
    document.getElementById('parecidos-alerta').style.display = dados.possivel_duplicidade ? 'block' : 'none';
    document.getElementById('parecidos-lista').innerHTML = dados.semelhantes.map((s) => `
      <li><a href="achados.html?achado=${s.id}" target="_blank" rel="noopener">#${s.id} ${esc(s.titulo)}</a>
        — <b>${s.percentual}%</b> · ${esc(s.orgao_nome)} · ${esc(s.severidade)}</li>`).join('');
    document.getElementById('parecidos-box').style.display = 'block';
  } catch (e) {
    document.getElementById('parecidos-box').style.display = 'none';
  }
}

function agendarParecidos() {
  clearTimeout(temporizadorParecidos);
  temporizadorParecidos = setTimeout(buscarParecidos, 900);
}
['achado-titulo', 'achado-descricao'].forEach((id) => document.getElementById(id).addEventListener('input', agendarParecidos));
document.getElementById('achado-orgao').addEventListener('change', agendarParecidos);
document.getElementById('achado-orgao').addEventListener('change', () => montarSelectAuditoria(document.getElementById('achado-orgao').value, null));

// --- Conflito de edição (409): avisa e oferece recarregar os dados atuais ---
function preencherFormulario(a) {
  document.getElementById('achado-versao').value = a.versao ?? '';
  document.getElementById('achado-titulo').value = a.titulo;
  document.getElementById('achado-descricao').value = a.descricao;
  document.getElementById('achado-orgao').value = a.orgao_id;
  montarSelectAuditoria(a.orgao_id, a.auditoria_id);
  document.getElementById('achado-severidade').value = a.severidade;
  document.getElementById('achado-status').value = a.status;
  document.getElementById('achado-recomendacao').value = a.recomendacao || '';
  aplicarSituacao(a);
}

function mostrarConflito(dados) {
  alertaForm.className = 'alerta erro-geral';
  alertaForm.innerHTML = '';
  const msg = document.createElement('div');
  msg.textContent = dados.erro;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-secundario btn-pequeno';
  btn.style.marginTop = '8px';
  btn.textContent = 'Recarregar dados atuais (descarta o que você digitou)';
  btn.addEventListener('click', () => {
    preencherFormulario(dados.achado);
    alertaForm.className = 'alerta sucesso';
    alertaForm.textContent = 'Dados atuais carregados. Refaça sua alteração e salve novamente.';
    carregarHistorico(dados.achado.id);
    carregarAchados();
  });
  alertaForm.appendChild(msg);
  alertaForm.appendChild(btn);
}

// --- Exportação CSV (respeita os filtros atuais) ---
document.getElementById('btn-exportar').addEventListener('click', async () => {
  const btn = document.getElementById('btn-exportar');
  btn.disabled = true;
  btn.textContent = 'Exportando...';
  try {
    const resposta = await fetch(`${API_URL}/achados/exportar.csv?${parametrosFiltro().toString()}`, { headers: headersAutenticados() });
    if (resposta.status === 401) return logout();
    if (!resposta.ok) throw new Error('Falha ao exportar');
    const blob = await resposta.blob();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'achados.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  } catch (erro) {
    alert('Não foi possível exportar o CSV. Verifique a conexão com o servidor.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Exportar CSV';
  }
});

// --- Aba "Histórico de auditoria" (quem fez o quê e quando) ---
const NOMES_ACAO = { criar: 'Criou o achado', editar: 'Editou o achado', excluir: 'Excluiu o achado', restaurar: 'Desfez a última edição' };
const NOMES_CAMPO = {
  titulo: 'Título', descricao: 'Descrição', severidade: 'Severidade', status: 'Status', orgao_id: 'Órgão (id)', recomendacao: 'Recomendação',
  responsavel: 'Responsável', prazo: 'Prazo', excluido: 'Excluído',
};
const NOMES_ACAO_PLANO = { criar: 'Criou um plano de ação', editar: 'Editou um plano de ação', excluir: 'Excluiu um plano de ação' };

const ABAS = ['dados', 'planos', 'auditoria'];
function mostrarAba(aba) {
  formAchado.style.display = aba === 'dados' ? 'block' : 'none';
  document.getElementById('painel-planos').style.display = aba === 'planos' ? 'block' : 'none';
  document.getElementById('painel-auditoria').style.display = aba === 'auditoria' ? 'block' : 'none';
  ABAS.forEach((nome) => document.getElementById(`aba-${nome}`).classList.toggle('ativa', nome === aba));
}

// Mostra a aba e carrega o conteúdo dela
function abrirAba(aba) {
  mostrarAba(aba);
  if (aba === 'planos') carregarPlanos();
  if (aba === 'auditoria') carregarAuditoria(document.getElementById('achado-id').value);
}

async function carregarAuditoria(id) {
  const alvo = document.getElementById('lista-auditoria');
  alvo.innerHTML = '<div class="vazio">Carregando...</div>';
  try {
    const { ok, dados } = await api(`/achados/${id}/auditoria`);
    if (!ok) throw new Error(dados.erro);
    alvo.innerHTML = dados.auditoria.length ? dados.auditoria.map((a) => `
      <div class="item-auditoria">
        <b>${esc(a.usuario_nome)}</b> — ${esc((a.entidade === 'plano' ? NOMES_ACAO_PLANO : NOMES_ACAO)[a.acao] || a.acao)}
        <span class="data-auditoria">${esc(formatarDataHora(a.criado_em))}</span>
        ${a.motivo ? `<div class="motivo-auditoria">Justificativa: ${esc(a.motivo)}</div>` : ''}
        ${a.mudancas.length ? '<ul>' + a.mudancas.map((m) => `<li>${esc(NOMES_CAMPO[m.campo] || m.campo)}: <s>${esc(m.antes ?? '—')}</s> → ${esc(m.depois ?? '—')}</li>`).join('') + '</ul>' : ''}
      </div>`).join('') : '<div class="vazio">Nenhum registro de auditoria para este achado (anterior à auditoria).</div>';
  } catch (e) {
    alvo.innerHTML = '<div class="vazio">Não foi possível carregar a auditoria.</div>';
  }
}

ABAS.forEach((nome) => document.getElementById(`aba-${nome}`).addEventListener('click', () => abrirAba(nome)));
['btn-fechar-auditoria', 'btn-fechar-planos'].forEach((id) => {
  document.getElementById(id).addEventListener('click', () => overlayForm.classList.remove('aberto'));
});
document.getElementById('btn-ia-plano').addEventListener('click', () => {
  const texto = document.getElementById('achado-recomendacao').value.trim();
  abrirAba('planos');
  abrirPlanoComTexto(texto);
});

// --- Histórico de edições e desfazer (Memento) ---
async function carregarHistorico(id) {
  const lista = document.getElementById('lista-historico');
  const btnDesfazer = document.getElementById('btn-desfazer');
  lista.innerHTML = '<li class="vazio-hist">Carregando...</li>';
  try {
    const { ok, dados } = await api(`/achados/${id}/historico`);
    if (!ok) throw new Error(dados.erro);
    lista.innerHTML = dados.historico.length
      ? dados.historico.map((i) => `<li>${esc(i.rotulo)} — ${esc(formatarDataHora(i.criado_em))}</li>`).join('')
      : '<li class="vazio-hist">Nenhuma edição registrada.</li>';
    btnDesfazer.disabled = dados.historico.length === 0;
  } catch (e) {
    lista.innerHTML = '<li class="vazio-hist">Não foi possível carregar o histórico.</li>';
  }
}

document.getElementById('btn-desfazer').addEventListener('click', async () => {
  const id = document.getElementById('achado-id').value;
  const erroEl = document.getElementById('erro-desfazer');
  const btn = document.getElementById('btn-desfazer');
  erroEl.textContent = '';
  btn.disabled = true;
  try {
    const { ok, dados } = await api(`/achados/${id}/desfazer`, { method: 'POST' });
    if (!ok) { erroEl.textContent = dados.erro || 'Não foi possível desfazer.'; return; }
    const a = dados.achado;
    document.getElementById('achado-titulo').value = a.titulo;
    document.getElementById('achado-descricao').value = a.descricao;
    document.getElementById('achado-orgao').value = a.orgao_id;
    montarSelectAuditoria(a.orgao_id, a.auditoria_id);
    document.getElementById('achado-severidade').value = a.severidade;
    document.getElementById('achado-status').value = a.status;
    document.getElementById('achado-recomendacao').value = a.recomendacao || '';
    document.getElementById('achado-versao').value = a.versao ?? ''; // o desfazer também muda a versão
    aplicarSituacao(a);
    carregarAchados();
  } catch (e) {
    erroEl.textContent = 'Erro de conexão com o servidor.';
  } finally {
    await carregarHistorico(id);
  }
});

// --- IA local: recomendação automática ---
let usoIaAtual = null;       // id do registro em ia_uso da sugestão exibida
let textoAntesDaIA = '';     // texto anterior do campo, restaurado ao descartar

function resetarIA() {
  usoIaAtual = null;
  ['ia-box', 'ia-carregando', 'ia-erro', 'ia-resultado', 'ia-decisao'].forEach((id) => { document.getElementById(id).style.display = 'none'; });
  document.getElementById('ia-acoes').style.display = 'flex';
  document.getElementById('btn-ia-plano').style.display = 'none';
  document.getElementById('btn-gerar-ia').disabled = false;
}

async function informarResultadoIA(resultado) {
  if (!usoIaAtual) return;
  try { await api(`/ia/uso/${usoIaAtual}/resultado`, { method: 'POST', body: JSON.stringify({ resultado }) }); } catch (e) { console.error(e); }
}

document.getElementById('btn-gerar-ia').addEventListener('click', async () => {
  const titulo = document.getElementById('achado-titulo').value.trim();
  const descricao = document.getElementById('achado-descricao').value.trim();
  const orgaoId = document.getElementById('achado-orgao').value;
  const severidade = document.getElementById('achado-severidade').value;
  const caixa = document.getElementById('ia-box');
  const erroIA = document.getElementById('ia-erro');
  resetarIA();
  caixa.style.display = 'block';
  if (!titulo || !descricao || !orgaoId || !severidade) {
    erroIA.style.display = 'block';
    erroIA.textContent = 'Preencha título, descrição, órgão e severidade antes de gerar a recomendação.';
    return;
  }
  const orgao = cacheOrgaos.find((o) => String(o.id) === String(orgaoId));
  const btn = document.getElementById('btn-gerar-ia');
  btn.disabled = true;
  document.getElementById('ia-carregando').style.display = 'block';
  try {
    const idAchado = document.getElementById('achado-id').value;
    const { ok, dados } = await api('/ia/recomendacao', {
      method: 'POST',
      body: JSON.stringify({ titulo, descricao, severidade, orgao_nome: orgao ? orgao.nome : '', orgao_tipo: orgao ? orgao.tipo : '', achado_id: idAchado || undefined }),
    });
    document.getElementById('ia-carregando').style.display = 'none';
    if (!ok) {
      erroIA.style.display = 'block';
      erroIA.textContent = dados.erro || 'Não foi possível gerar a recomendação.';
      return;
    }
    if (dados.substituida) {
      // O servidor barrou a saída (lei/artigo/número inventado): nada é colocado no campo, só o aviso
      erroIA.style.display = 'block';
      erroIA.textContent = dados.recomendacao;
      usoIaAtual = null;
      return;
    }
    const campo = document.getElementById('achado-recomendacao');
    textoAntesDaIA = campo.value;
    campo.value = dados.recomendacao;
    usoIaAtual = dados.uso_id;
    document.getElementById('ia-meta').textContent = `Modelo: ${dados.modelo} · Tempo de resposta: ${(dados.tempo_ms / 1000).toFixed(1)}s`
      + (dados.truncada ? ' · texto reduzido ao limite de 2.000 caracteres' : '');
    document.getElementById('ia-base').innerHTML = Object.entries(dados.base_utilizada)
      .map(([k, v]) => `<li><b>${esc(k)}:</b> ${esc(v ?? '—')}</li>`).join('');
    document.getElementById('ia-resultado').style.display = 'block';
  } catch (erro) {
    document.getElementById('ia-carregando').style.display = 'none';
    erroIA.style.display = 'block';
    erroIA.textContent = 'Erro de conexão com o servidor. O restante do formulário continua funcionando.';
  } finally {
    btn.disabled = false;
  }
});

function decidirIA(resultado) {
  informarResultadoIA(resultado);
  document.getElementById('ia-acoes').style.display = 'none';
  const decisao = document.getElementById('ia-decisao');
  decisao.style.display = 'block';
  if (resultado === 'descartada') {
    document.getElementById('achado-recomendacao').value = textoAntesDaIA;
    decisao.textContent = 'Sugestão descartada.';
  } else if (document.getElementById('achado-id').value) {
    decisao.textContent = 'Sugestão aceita. Revise o texto e salve o achado.';
    document.getElementById('btn-ia-plano').style.display = 'inline-block';
  } else {
    decisao.textContent = 'Sugestão aceita. Salve o achado para depois transformar a recomendação em plano de ação.';
  }
  usoIaAtual = null;
}
document.getElementById('btn-ia-aceitar').addEventListener('click', () => decidirIA('aceita'));
document.getElementById('btn-ia-descartar').addEventListener('click', () => decidirIA('descartada'));

document.getElementById('menu').innerHTML = montarMenu('achados.html');
obterToken();
// Atualiza os dados do usuário (perfil) a partir do servidor antes de montar a lista
api('/auth/verify')
  .then(({ ok, dados }) => {
    if (ok && dados.usuario) {
      usuarioAtual = dados.usuario;
      localStorage.setItem('saac_usuario', JSON.stringify(dados.usuario));
    }
  })
  .catch(() => {})
  .then(carregarOrgaosSelects)
  .then(carregarAuditoriasSelects)
  .then(() => {
    // Links do dashboard e do órgão chegam com os filtros na URL
    const url = new URLSearchParams(window.location.search);
    if (url.get('atrasados') === '1') document.getElementById('filtro-atrasados').checked = true;
    if (url.get('orgao_id')) document.getElementById('filtro-orgao').value = url.get('orgao_id');
    if (url.get('auditoria_id')) document.getElementById('filtro-auditoria').value = url.get('auditoria_id');
    return carregarAchados();
  })
  .then(async () => {
    // Link de "achados parecidos": achados.html?achado=ID abre o achado
    const id = new URLSearchParams(window.location.search).get('achado');
    if (!id) return;
    const { ok, dados } = await api('/achados/' + encodeURIComponent(id));
    if (ok && dados.achado) abrirFormEdicao(dados.achado.id, [dados.achado]);
  });
