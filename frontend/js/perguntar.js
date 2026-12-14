// perguntar.js — "Pergunte ao SAAC": chat que mostra a resposta, as fontes numeradas e as consultas executadas
document.getElementById('menu').innerHTML = montarMenu('perguntar.html');

const $ = (id) => document.getElementById(id);
const MODOS = { llm: 'IA escolheu as consultas', regras: 'consultas escolhidas por regras (IA indisponível ou inválida)', recusa: 'fora do escopo', sem_resposta: 'sem resposta' };

$('chat-pergunta').addEventListener('input', () => { $('chat-contador').textContent = $('chat-pergunta').value.length; });
$('chat-sugestoes').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-q]');
  if (b) enviar(b.dataset.q);
});
$('chat-form').addEventListener('submit', (e) => { e.preventDefault(); enviar($('chat-pergunta').value); });

function bolha(classe, html) {
  $('chat-vazio')?.remove();
  const div = document.createElement('div');
  div.className = `chat-bolha ${classe}`;
  div.innerHTML = html;
  $('chat-mensagens').appendChild(div);
  div.scrollIntoView({ block: 'nearest' });
  return div;
}

// Troca [1] por um selo que aponta para a fonte; o texto já foi escapado
const comReferencias = (texto) => esc(texto).replace(/\[(\d+)\]/g, '<sup class="chat-ref">[$1]</sup>');

function fontesHtml(fontes) {
  if (!fontes.length) return '';
  const itens = fontes.map((f) => `<li><b>[${f.n}] ${esc(f.ferramenta)}</b>: ${esc(f.fato)}<br><code class="chat-consulta">${esc(f.consulta)}${f.parametros && f.parametros.length ? ` — parâmetros: ${esc(JSON.stringify(f.parametros))}` : ''}</code></li>`).join('');
  return `<details class="ia-base" open><summary>Fontes e consultas executadas (${fontes.length})</summary><ol class="chat-fontes">${itens}</ol></details>`;
}

async function enviar(texto) {
  const pergunta = String(texto || '').trim();
  if (pergunta.length < 5) { bolha('chat-erro', 'Escreva uma pergunta com pelo menos 5 caracteres.'); return; }
  bolha('chat-usuario', esc(pergunta));
  $('chat-pergunta').value = '';
  $('chat-contador').textContent = '0';
  const espera = bolha('chat-ia', '⏳ Consultando os dados...');
  $('chat-enviar').disabled = true;
  try {
    const { ok, dados } = await api('/ia/perguntar', { method: 'POST', body: JSON.stringify({ pergunta }) });
    if (!ok) { espera.className = 'chat-bolha chat-erro'; espera.innerHTML = esc(dados.erro || 'Não foi possível responder agora.'); return; }
    espera.className = `chat-bolha chat-ia${dados.respondida ? '' : ' chat-sem-resposta'}`;
    espera.innerHTML = `<p>${comReferencias(dados.resposta)}</p>${fontesHtml(dados.fontes)}`
      + `<p class="ia-meta">${esc(MODOS[dados.modo] || dados.modo)} · ${esc(dados.modelo || '')} · ${(dados.tempo_ms / 1000).toFixed(1).replace('.', ',')} s</p>`;
  } catch (erro) {
    espera.className = 'chat-bolha chat-erro';
    espera.textContent = 'Falha de comunicação com o servidor.';
  } finally {
    $('chat-enviar').disabled = false;
    $('chat-pergunta').focus();
  }
}
