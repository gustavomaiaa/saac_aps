// orgaos.js — CRUD de Orgaos (listar, criar, editar, excluir)
let orgaoParaExcluir = null;
let usuarioAtual = usuarioLogado();

// Somente administradores criam, editam e excluem órgãos (o servidor também valida)
function ehAdmin() {
  return !!usuarioAtual && usuarioAtual.perfil === 'admin';
}

const tbody = document.getElementById('tbody-orgaos');
const vazio = document.getElementById('vazio-orgaos');
const overlayForm = document.getElementById('overlay-form');
const overlayExcluir = document.getElementById('overlay-excluir');
const formOrgao = document.getElementById('form-orgao');
const formTitulo = document.getElementById('form-titulo');
const alertaForm = document.getElementById('alerta-form');

const CLASSE_RISCO = { 'Baixo risco': 'badge-risco-baixo', 'Médio risco': 'badge-risco-medio', 'Alto risco': 'badge-risco-alto' };

async function carregarOrgaos() {
  vazio.style.display = 'block';
  vazio.textContent = 'Carregando órgãos...';
  try {
    const { ok, dados } = await api('/orgaos');
    if (!ok) throw new Error(dados.erro);
    tbody.innerHTML = '';
    vazio.textContent = 'Nenhum órgão cadastrado ainda.';
    vazio.style.display = dados.orgaos.length === 0 ? 'block' : 'none';
    const ranking = document.getElementById('ordem-orgaos').value === 'ranking';
    const lista = ranking ? [...dados.orgaos].sort((a, b) => b.indice - a.indice || a.nome.localeCompare(b.nome, 'pt-BR')) : dados.orgaos;
    lista.forEach((orgao, posicao) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${ranking ? `${posicao + 1}º ` : ''}<a href="orgao.html?id=${orgao.id}">${esc(orgao.nome)}</a></td><td>${esc(orgao.tipo)}</td><td>${orgao.total_achados}</td>
        <td><b>${orgao.indice}</b> <span class="badge ${CLASSE_RISCO[orgao.classificacao]}">${esc(orgao.classificacao)}</span></td>
        <td>${esc(formatarData(orgao.criado_em))}</td>
        <td class="acoes">${ehAdmin() ? `
          <button class="btn btn-secundario btn-pequeno" data-editar="${orgao.id}">Editar</button>
          <button class="btn btn-perigo btn-pequeno" data-excluir="${orgao.id}" data-nome="${esc(orgao.nome)}">Excluir</button>` : '<span class="sem-permissao" title="Apenas administradores editam órgãos">Somente leitura</span>'}
        </td>`;
      tbody.appendChild(tr);
    });
    document.querySelectorAll('[data-editar]').forEach((btn) => {
      btn.addEventListener('click', () => abrirFormEdicao(btn.dataset.editar, dados.orgaos));
    });
    document.querySelectorAll('[data-excluir]').forEach((btn) => {
      btn.addEventListener('click', () => abrirConfirmacaoExclusao(btn.dataset.excluir, btn.dataset.nome));
    });
  } catch (erro) {
    console.error('Erro ao carregar órgãos:', erro);
    tbody.innerHTML = '';
    vazio.style.display = 'block';
    vazio.textContent = erro instanceof TypeError
      ? 'Erro de conexão com o servidor. Verifique se o backend está rodando.' : (erro.message || 'Não foi possível carregar os órgãos.');
  }
}

function limparFormulario() {
  document.getElementById('orgao-id').value = '';
  document.getElementById('orgao-nome').value = '';
  document.getElementById('orgao-tipo').value = '';
  document.getElementById('erro-nome').textContent = '';
  document.getElementById('erro-tipo').textContent = '';
  alertaForm.className = 'alerta';
  alertaForm.textContent = '';
}

function abrirFormNovo() {
  limparFormulario();
  formTitulo.textContent = 'Novo Órgão';
  overlayForm.classList.add('aberto');
}

function abrirFormEdicao(id, orgaos) {
  limparFormulario();
  const orgao = orgaos.find((o) => String(o.id) === String(id));
  if (!orgao) return;
  formTitulo.textContent = 'Editar Órgão';
  document.getElementById('orgao-id').value = orgao.id;
  document.getElementById('orgao-nome').value = orgao.nome;
  document.getElementById('orgao-tipo').value = orgao.tipo;
  overlayForm.classList.add('aberto');
}

function abrirConfirmacaoExclusao(id, nome) {
  orgaoParaExcluir = id;
  document.getElementById('nome-orgao-excluir').textContent = nome;
  document.getElementById('alerta-excluir').className = 'alerta';
  document.getElementById('alerta-excluir').textContent = '';
  overlayExcluir.classList.add('aberto');
}

document.getElementById('btn-novo-orgao').addEventListener('click', abrirFormNovo);
document.getElementById('ordem-orgaos').addEventListener('change', carregarOrgaos);
document.getElementById('btn-cancelar-form').addEventListener('click', () => overlayForm.classList.remove('aberto'));
document.getElementById('btn-cancelar-excluir').addEventListener('click', () => overlayExcluir.classList.remove('aberto'));

formOrgao.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('orgao-id').value;
  const nome = document.getElementById('orgao-nome').value.trim();
  const tipo = document.getElementById('orgao-tipo').value;

  let valido = true;
  document.getElementById('erro-nome').textContent = '';
  document.getElementById('erro-tipo').textContent = '';
  if (nome.length < 3) { document.getElementById('erro-nome').textContent = 'Informe pelo menos 3 caracteres.'; valido = false; }
  if (!tipo) { document.getElementById('erro-tipo').textContent = 'Selecione um tipo.'; valido = false; }
  if (!valido) return;

  const btnSalvar = document.getElementById('btn-salvar-orgao');
  btnSalvar.disabled = true;
  btnSalvar.textContent = 'Salvando...';

  try {
    const metodo = id ? 'PUT' : 'POST';
    const { ok, dados } = await api(id ? `/orgaos/${id}` : '/orgaos', { method: metodo, body: JSON.stringify({ nome, tipo }) });
    if (!ok || !dados.sucesso) {
      alertaForm.className = 'alerta erro-geral';
      alertaForm.textContent = dados.erro || 'Não foi possível salvar o órgão.';
      return;
    }
    overlayForm.classList.remove('aberto');
    carregarOrgaos();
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
    const { ok, dados } = await api(`/orgaos/${orgaoParaExcluir}`, { method: 'DELETE' });
    if (!ok || !dados.sucesso) {
      const alertaExcluir = document.getElementById('alerta-excluir');
      alertaExcluir.className = 'alerta erro-geral';
      alertaExcluir.textContent = dados.erro || 'Não foi possível excluir o órgão.';
      return;
    }
    overlayExcluir.classList.remove('aberto');
    carregarOrgaos();
  } catch (erro) {
    console.error(erro);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Excluir';
  }
});

document.getElementById('menu').innerHTML = montarMenu('orgaos.html');
obterToken();
// Atualiza o perfil a partir do servidor antes de montar a lista (mostra/oculta os botões)
api('/auth/verify')
  .then(({ ok, dados }) => {
    if (ok && dados.usuario) {
      usuarioAtual = dados.usuario;
      localStorage.setItem('saac_usuario', JSON.stringify(dados.usuario));
    }
  })
  .catch(() => {})
  .then(() => {
    document.getElementById('btn-novo-orgao').style.display = ehAdmin() ? '' : 'none';
    return carregarOrgaos();
  });
