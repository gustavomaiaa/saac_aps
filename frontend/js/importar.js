// importar.js — importar achados de um relatório com IA local: analisar → revisar (aceitar/editar/descartar) → gravar
document.getElementById('menu').innerHTML = montarMenu('importar.html');

const LIMITE = 40000;
let analise = null; // resposta de POST /ia/importar
const $ = (id) => document.getElementById(id);
const aviso = (id, texto, erro = true) => { const el = $(id); el.className = texto ? `alerta${erro ? ' erro-geral' : ' sucesso'}` : 'alerta'; el.textContent = texto || ''; };

$('imp-limite').textContent = LIMITE.toLocaleString('pt-BR');
$('imp-texto').addEventListener('input', () => {
  const n = $('imp-texto').value.length;
  $('imp-contador').textContent = n.toLocaleString('pt-BR');
  $('imp-contador').style.color = n > LIMITE ? '#991b1b' : '';
});

$('imp-arquivo').addEventListener('change', async () => {
  const arquivo = $('imp-arquivo').files[0];
  if (!arquivo) return;
  if (!/\.(txt|md)$/i.test(arquivo.name)) {
    aviso('imp-alerta', 'Só arquivos .txt ou .md são lidos. Para PDF ou Word, copie e cole o texto no campo abaixo.');
    $('imp-arquivo').value = '';
    return;
  }
  if (arquivo.size > LIMITE * 4) { aviso('imp-alerta', `O arquivo é grande demais (limite: ${LIMITE.toLocaleString('pt-BR')} caracteres).`); return; }
  aviso('imp-alerta', '');
  $('imp-texto').value = await arquivo.text();
  $('imp-texto').dispatchEvent(new Event('input'));
});

async function carregarAuditorias() {
  const { ok, dados } = await api('/auditorias?limite=100');
  const select = $('imp-auditoria');
  if (!ok) { select.innerHTML = '<option value="">Não foi possível carregar as auditorias</option>'; return; }
  const abertas = dados.dados.filter((a) => !['Concluída', 'Cancelada'].includes(a.status));
  select.innerHTML = abertas.length
    ? `<option value="">Selecione...</option>${abertas.map((a) => `<option value="${a.id}">${esc(a.titulo)} — ${esc(a.orgao_nome)} (${esc(a.status)})</option>`).join('')}`
    : '<option value="">Nenhuma auditoria aberta: crie uma em Auditorias</option>';
  const id = new URLSearchParams(window.location.search).get('auditoria_id');
  if (id && abertas.some((a) => String(a.id) === id)) select.value = id;
}

function desenharCandidatos(a) {
  $('imp-candidatos').innerHTML = a.candidatos.map((c) => `
    <div class="cartao-plano" data-ref="${c.ref}">
      <label class="filtro-check"><input type="checkbox" class="cand-marcar" ${c.possivel_duplicata ? '' : 'checked'} /> <b>Gravar este achado</b></label>
      ${c.possivel_duplicata ? `<div class="parecidos-alerta">⚠️ Possível duplicata (${c.possivel_duplicata.percentual}% parecido) de
        <a href="achados.html?achado=${c.possivel_duplicata.id}" target="_blank" rel="noopener">${esc(c.possivel_duplicata.titulo)}</a>. Desmarcado por padrão.</div>` : ''}
      <label class="campo-label">Título</label>
      <input type="text" class="cand-titulo" maxlength="200" value="${esc(c.titulo)}" />
      <label class="campo-label">Descrição</label>
      <textarea class="cand-descricao" maxlength="4000">${esc(c.descricao)}</textarea>
      <label class="campo-label">Severidade ${c.severidade_sugerida ? '<span class="ia-meta">(sugerida pela IA, confirme)</span>' : '<span class="ia-meta">(a IA não sugeriu: escolha)</span>'}</label>
      <select class="cand-severidade">
        <option value="">Selecione...</option>
        ${['Crítico', 'Alto', 'Médio', 'Baixo'].map((s) => `<option${s === c.severidade_sugerida ? ' selected' : ''}>${s}</option>`).join('')}
      </select>
      <details class="ia-base" open><summary>Trecho do relatório de onde vem</summary><blockquote class="trecho-origem">${esc(c.trecho_origem)}</blockquote></details>
    </div>`).join('') || '<p class="ajuda">Nenhum achado válido foi encontrado neste texto.</p>';
  $('imp-descartados-box').style.display = a.descartados.length ? 'block' : 'none';
  $('imp-descartados-resumo').textContent = `${a.descartados.length} candidato(s) descartado(s) automaticamente pela validação`;
  $('imp-descartados').innerHTML = a.descartados.map((d) => `<li><b>${esc(d.titulo)}</b> — ${esc(d.motivo)}</li>`).join('');
}

$('btn-analisar').addEventListener('click', async () => {
  aviso('imp-alerta', '');
  const texto = $('imp-texto').value.trim();
  const auditoriaId = $('imp-auditoria').value;
  if (!auditoriaId) return aviso('imp-alerta', 'Selecione a auditoria de destino.');
  if (texto.length < 50) return aviso('imp-alerta', 'Cole o texto do relatório (mínimo de 50 caracteres).');
  if (texto.length > LIMITE) return aviso('imp-alerta', `O texto tem ${texto.length.toLocaleString('pt-BR')} caracteres; o limite é ${LIMITE.toLocaleString('pt-BR')}. Divida o relatório em partes.`);
  $('btn-analisar').disabled = true;
  $('imp-carregando').style.display = 'block';
  try {
    const { ok, dados } = await api('/ia/importar', { method: 'POST', body: JSON.stringify({ texto, auditoria_id: Number(auditoriaId) }) });
    if (!ok) return aviso('imp-alerta', dados.erro || 'Não foi possível analisar o relatório.');
    analise = dados;
    $('imp-meta').textContent = `Modelo: ${dados.modelo} · Tempo: ${(dados.tempo_ms / 1000).toFixed(1)}s · ${dados.resumo.blocos} bloco(s) lido(s)`
      + `${dados.resumo.blocos_invalidos ? ` · ${dados.resumo.blocos_invalidos} bloco(s) sem resposta válida` : ''} · Auditoria: ${dados.auditoria.titulo}`;
    const dup = $('imp-aviso-dup');
    dup.style.display = dados.aviso_duplicatas ? 'block' : 'none';
    dup.textContent = dados.aviso_duplicatas ? `⚠️ ${dados.aviso_duplicatas}` : '';
    desenharCandidatos(dados);
    $('passo-texto').style.display = 'none';
    $('passo-revisao').style.display = 'block';
  } catch (erro) {
    console.error(erro);
    aviso('imp-alerta', 'Erro de conexão com o servidor.');
  } finally {
    $('btn-analisar').disabled = false;
    $('imp-carregando').style.display = 'none';
  }
});

function finalizar(titulo, texto) {
  $('passo-revisao').style.display = 'none';
  $('passo-final').style.display = 'block';
  $('imp-final-titulo').textContent = titulo;
  $('imp-final-texto').textContent = texto;
  $('imp-final-link').href = `auditoria.html?id=${analise.auditoria.id}`;
}

$('btn-gravar').addEventListener('click', async () => {
  aviso('imp-alerta-grav', '');
  const selecionados = [...document.querySelectorAll('#imp-candidatos .cartao-plano')].filter((c) => c.querySelector('.cand-marcar').checked).map((c) => ({
    titulo: c.querySelector('.cand-titulo').value.trim(), descricao: c.querySelector('.cand-descricao').value.trim(), severidade: c.querySelector('.cand-severidade').value,
  }));
  if (!selecionados.length) return aviso('imp-alerta-grav', 'Marque ao menos um achado para gravar (ou use "Descartar tudo").');
  const incompleto = selecionados.findIndex((s) => s.titulo.length < 5 || !s.descricao || !s.severidade);
  if (incompleto >= 0) return aviso('imp-alerta-grav', `O achado "${selecionados[incompleto].titulo || '(sem título)'}" está incompleto: confira título, descrição e severidade.`);
  $('btn-gravar').disabled = true;
  try {
    const { ok, dados } = await api('/ia/importar/confirmar', {
      method: 'POST', body: JSON.stringify({ auditoria_id: analise.auditoria.id, uso_id: analise.uso_id, achados: selecionados }),
    });
    if (!ok) return aviso('imp-alerta-grav', dados.erro || 'Não foi possível gravar os achados. Nada foi gravado.');
    finalizar('Achados gravados', dados.mensagem);
  } catch (erro) {
    console.error(erro);
    aviso('imp-alerta-grav', 'Erro de conexão com o servidor. Nada foi gravado.');
  } finally {
    $('btn-gravar').disabled = false;
  }
});

$('btn-descartar-tudo').addEventListener('click', async () => {
  try { await api(`/ia/uso/${analise.uso_id}/resultado`, { method: 'POST', body: JSON.stringify({ resultado: 'descartada' }) }); } catch (e) { /* silencioso */ }
  finalizar('Importação descartada', 'Nenhum achado foi gravado.');
});

obterToken();
carregarAuditorias();
