// auditorias.js — lista de Auditorias com filtros, criação e edição (admin e auditor) e exclusão (só admin)
let usuarioAtual = usuarioLogado();
let auditoriaParaExcluir = null;
let paginaAtual = 1;
let auditoriasDaPagina = [];

const ehAdmin = () => !!usuarioAtual && usuarioAtual.perfil === 'admin';
const tbody = document.getElementById('tbody-auditorias');
const vazio = document.getElementById('vazio-auditorias');
const overlayForm = document.getElementById('overlay-form');
const overlayExcluir = document.getElementById('overlay-excluir');
const alertaForm = document.getElementById('alerta-form');

async function carregarSelects() {
  const [orgaos, responsaveis] = await Promise.all([api('/orgaos'), api('/auditorias/responsaveis')]);
  const opcoes = (lista) => lista.map((x) => `<option value="${x.id}">${esc(x.nome)}</option>`).join('');
  if (orgaos.ok) {
    document.getElementById('filtro-orgao').innerHTML = `<option value="">Todos</option>${opcoes(orgaos.dados.orgaos)}`;
    document.getElementById('auditoria-orgao').innerHTML = `<option value="">Selecione...</option>${opcoes(orgaos.dados.orgaos)}`;
  }
  if (responsaveis.ok) {
    document.getElementById('filtro-responsavel').innerHTML = `<option value="">Todos</option>${opcoes(responsaveis.dados.dados)}`;
    document.getElementById('auditoria-responsavel').innerHTML = `<option value="">Selecione...</option>${opcoes(responsaveis.dados.dados)}`;
  }
}

function parametrosFiltro() {
  const params = new URLSearchParams();
  const campos = { q: 'filtro-busca', orgao_id: 'filtro-orgao', responsavel_id: 'filtro-responsavel', status: 'filtro-status' };
  Object.entries(campos).forEach(([nome, id]) => {
    const valor = document.getElementById(id).value.trim();
    if (valor) params.set(nome, valor);
  });
  return params;
}

async function carregarAuditorias() {
  const carregando = document.getElementById('carregando-auditorias');
  const paginacao = document.getElementById('paginacao');
  carregando.style.display = 'block';
  vazio.style.display = 'none';
  try {
    const params = parametrosFiltro();
    params.set('pagina', paginaAtual);
    params.set('limite', 10);
    const { ok, dados } = await api(`/auditorias?${params.toString()}`);
    if (!ok) throw new Error(dados.erro || 'Não foi possível carregar as auditorias.');
    paginaAtual = dados.pagina;
    auditoriasDaPagina = dados.dados;
    vazio.style.display = dados.dados.length === 0 ? 'block' : 'none';
    tbody.innerHTML = dados.dados.map((a) => `
      <tr>
        <td><a href="auditoria.html?id=${a.id}">${esc(a.titulo)}</a></td>
        <td>${esc(a.orgao_nome)}</td>
        <td>${esc(formatarDiaIso(a.periodo_inicio))} a ${esc(formatarDiaIso(a.periodo_fim))}</td>
        <td>${esc(a.responsavel_nome)}</td>
        <td><span class="badge ${classeStatusAuditoria(a.status)}">${esc(a.status)}</span></td>
        <td>${a.total_achados} <span class="detalhe">(${a.achados_abertos} em aberto)</span></td>
        <td class="acoes">
          <a class="btn btn-secundario btn-pequeno" href="auditoria.html?id=${a.id}">Abrir</a>
          <button class="btn btn-secundario btn-pequeno" data-editar="${a.id}">Editar</button>
          ${ehAdmin() ? `<button class="btn btn-perigo btn-pequeno" data-excluir="${a.id}" data-titulo="${esc(a.titulo)}">Excluir</button>` : ''}
        </td>
      </tr>`).join('');
    tbody.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => abrirFormEdicao(b.dataset.editar)));
    tbody.querySelectorAll('[data-excluir]').forEach((b) => b.addEventListener('click', () => abrirConfirmacaoExclusao(b.dataset.excluir, b.dataset.titulo)));
    paginacao.style.display = dados.total > 0 ? 'flex' : 'none';
    document.getElementById('info-pagina').textContent = `Página ${dados.pagina} de ${dados.paginas} — ${dados.total} auditoria(s)`;
    document.getElementById('btn-anterior').disabled = dados.pagina <= 1;
    document.getElementById('btn-proxima').disabled = dados.pagina >= dados.paginas;
  } catch (erro) {
    console.error('Erro ao carregar auditorias:', erro);
    tbody.innerHTML = '';
    paginacao.style.display = 'none';
    vazio.style.display = 'block';
    vazio.textContent = erro instanceof TypeError ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : erro.message;
  } finally {
    carregando.style.display = 'none';
  }
}

function limparFormulario() {
  ['id', 'versao', 'titulo', 'escopo', 'inicio', 'fim', 'orgao', 'responsavel'].forEach((c) => { document.getElementById(`auditoria-${c}`).value = ''; });
  ['titulo', 'escopo', 'inicio', 'fim', 'orgao', 'responsavel'].forEach((c) => { document.getElementById(`erro-${c}`).textContent = ''; });
  document.getElementById('auditoria-responsavel').value = usuarioAtual ? String(usuarioAtual.id) : '';
  alertaForm.className = 'alerta';
  alertaForm.textContent = '';
}

function preencher(a) {
  document.getElementById('auditoria-id').value = a.id;
  document.getElementById('auditoria-versao').value = a.versao;
  document.getElementById('auditoria-titulo').value = a.titulo;
  document.getElementById('auditoria-escopo').value = a.escopo;
  document.getElementById('auditoria-inicio').value = a.periodo_inicio;
  document.getElementById('auditoria-fim').value = a.periodo_fim;
  document.getElementById('auditoria-orgao').value = a.orgao_id;
  document.getElementById('auditoria-responsavel').value = a.responsavel_id;
}

function abrirFormNovo() {
  limparFormulario();
  document.getElementById('form-titulo').textContent = 'Nova Auditoria';
  overlayForm.classList.add('aberto');
}

function abrirFormEdicao(id) {
  const a = auditoriasDaPagina.find((x) => String(x.id) === String(id));
  if (!a) return;
  limparFormulario();
  preencher(a);
  document.getElementById('form-titulo').textContent = 'Editar Auditoria';
  if (['Concluída', 'Cancelada'].includes(a.status)) {
    alertaForm.className = 'alerta erro-geral';
    alertaForm.textContent = `Auditoria ${a.status.toLowerCase()}: os dados ficam congelados. Um administrador pode reabri-la na página da auditoria.`;
  }
  overlayForm.classList.add('aberto');
}

function abrirConfirmacaoExclusao(id, titulo) {
  auditoriaParaExcluir = id;
  document.getElementById('titulo-excluir').textContent = titulo;
  document.getElementById('alerta-excluir').className = 'alerta';
  document.getElementById('alerta-excluir').textContent = '';
  overlayExcluir.classList.add('aberto');
}

document.getElementById('btn-nova-auditoria').addEventListener('click', abrirFormNovo);
document.getElementById('btn-cancelar-form').addEventListener('click', () => overlayForm.classList.remove('aberto'));
document.getElementById('btn-cancelar-excluir').addEventListener('click', () => overlayExcluir.classList.remove('aberto'));
document.getElementById('btn-filtrar').addEventListener('click', () => { paginaAtual = 1; carregarAuditorias(); });
document.getElementById('filtro-busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') { paginaAtual = 1; carregarAuditorias(); } });
document.getElementById('btn-anterior').addEventListener('click', () => { paginaAtual -= 1; carregarAuditorias(); });
document.getElementById('btn-proxima').addEventListener('click', () => { paginaAtual += 1; carregarAuditorias(); });
document.getElementById('btn-limpar-filtro').addEventListener('click', () => {
  ['filtro-busca', 'filtro-orgao', 'filtro-responsavel', 'filtro-status'].forEach((id) => { document.getElementById(id).value = ''; });
  paginaAtual = 1;
  carregarAuditorias();
});

document.getElementById('form-auditoria').addEventListener('submit', async (e) => {
  e.preventDefault();
  const valor = (c) => document.getElementById(`auditoria-${c}`).value.trim();
  const id = valor('id');
  const dados = {
    titulo: valor('titulo'), escopo: valor('escopo'), periodo_inicio: valor('inicio'), periodo_fim: valor('fim'),
    orgao_id: Number(valor('orgao')) || null, responsavel_id: Number(valor('responsavel')) || null,
  };
  ['titulo', 'escopo', 'inicio', 'fim', 'orgao', 'responsavel'].forEach((c) => { document.getElementById(`erro-${c}`).textContent = ''; });
  let valido = true;
  const erro = (campo, texto) => { document.getElementById(`erro-${campo}`).textContent = texto; valido = false; };
  if (dados.titulo.length < 5) erro('titulo', 'Informe pelo menos 5 caracteres.');
  if (dados.escopo.length < 5) erro('escopo', 'Descreva o escopo da auditoria.');
  if (!dados.periodo_inicio) erro('inicio', 'Informe a data de início.');
  if (!dados.periodo_fim) erro('fim', 'Informe a data de fim.');
  if (dados.periodo_inicio && dados.periodo_fim && dados.periodo_fim < dados.periodo_inicio) erro('fim', 'O fim não pode ser anterior ao início.');
  if (!dados.orgao_id) erro('orgao', 'Selecione o órgão.');
  if (!dados.responsavel_id) erro('responsavel', 'Selecione o responsável.');
  if (!valido) return;

  const btn = document.getElementById('btn-salvar-auditoria');
  btn.disabled = true;
  btn.textContent = 'Salvando...';
  try {
    const versao = valor('versao');
    const r = await api(id ? `/auditorias/${id}` : '/auditorias', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify({ ...dados, ...(id && versao ? { versao: Number(versao) } : {}) }),
    });
    if (r.status === 409 && r.dados.versao_atual) {
      preencher(r.dados.auditoria);
      alertaForm.className = 'alerta erro-geral';
      alertaForm.textContent = `${r.dados.erro} Os dados atuais foram carregados no formulário.`;
      return;
    }
    if (!r.ok || !r.dados.sucesso) {
      alertaForm.className = 'alerta erro-geral';
      alertaForm.textContent = r.dados.erro || 'Não foi possível salvar a auditoria.';
      return;
    }
    overlayForm.classList.remove('aberto');
    carregarAuditorias();
  } catch (erroRede) {
    alertaForm.className = 'alerta erro-geral';
    alertaForm.textContent = 'Erro de conexão com o servidor.';
    console.error(erroRede);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Salvar';
  }
});

document.getElementById('btn-confirmar-excluir').addEventListener('click', async () => {
  const btn = document.getElementById('btn-confirmar-excluir');
  btn.disabled = true;
  try {
    const { ok, dados } = await api(`/auditorias/${auditoriaParaExcluir}`, { method: 'DELETE' });
    if (!ok || !dados.sucesso) {
      const alerta = document.getElementById('alerta-excluir');
      alerta.className = 'alerta erro-geral';
      alerta.textContent = dados.erro || 'Não foi possível excluir a auditoria.';
      return;
    }
    overlayExcluir.classList.remove('aberto');
    carregarAuditorias();
  } catch (erro) {
    console.error(erro);
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('menu').innerHTML = montarMenu('auditorias.html');
obterToken();
api('/auth/verify')
  .then(({ ok, dados }) => {
    if (ok && dados.usuario) {
      usuarioAtual = dados.usuario;
      localStorage.setItem('saac_usuario', JSON.stringify(dados.usuario));
    }
  })
  .catch(() => {})
  .then(carregarSelects)
  .then(() => {
    const url = new URLSearchParams(window.location.search);
    if (url.get('orgao_id')) document.getElementById('filtro-orgao').value = url.get('orgao_id');
    return carregarAuditorias();
  })
  .then(async () => {
    // Link "Editar dados" da página da auditoria: auditorias.html?editar=ID
    const id = new URLSearchParams(window.location.search).get('editar');
    if (!id) return;
    const { ok, dados } = await api(`/auditorias/${encodeURIComponent(id)}`);
    if (!ok) return;
    auditoriasDaPagina = [dados.auditoria];
    abrirFormEdicao(dados.auditoria.id);
  });
