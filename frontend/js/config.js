// A imagem nginx define SAAC_API_URL como /api; no modo local vale o endereço do backend.
const API_URL = globalThis.SAAC_API_URL || 'http://localhost:3000/api';

function obterToken() {
  const token = localStorage.getItem('saac_token');
  if (!token) {
    window.location.href = 'login.html';
    return null;
  }
  return token;
}

function headersAutenticados() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${obterToken()}`,
  };
}

function logout() {
  localStorage.removeItem('saac_token');
  localStorage.removeItem('saac_usuario');
  window.location.href = 'login.html';
}

// Escapa antes de inserir em innerHTML, contra XSS.
function esc(valor) {
  const mapa = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(valor ?? '').replace(/[&<>"']/g, (c) => mapa[c]);
}

// Em 401 limpa a sessão e volta para o login. Erros de rede lançam exceção.
async function api(caminho, opcoes = {}) {
  const resposta = await fetch(`${API_URL}${caminho}`, {
    ...opcoes,
    headers: { ...headersAutenticados(), ...(opcoes.headers || {}) },
  });
  let dados = {};
  try { dados = await resposta.json(); } catch (e) { dados = {}; }
  if (resposta.status === 401) logout();
  return { ok: resposta.ok, status: resposta.status, dados };
}

function usuarioLogado() {
  try { return JSON.parse(localStorage.getItem('saac_usuario')) || null; } catch (e) { return null; }
}

function montarMenu(ativo) {
  const itens = [['dashboard.html', 'Dashboard'], ['orgaos.html', 'Órgãos'], ['auditorias.html', 'Auditorias'], ['achados.html', 'Achados'], ['importar.html', 'Importar relatório'], ['perguntar.html', 'Pergunte ao SAAC'], ['relatorio.html', 'Relatório']];
  const usuario = usuarioLogado();
  if (usuario && usuario.perfil === 'admin') itens.push(['qualidade-ia.html', 'Qualidade da IA']); // só administradores
  const links = itens.map(([href, nome]) => `<a href="${href}"${ativo === href ? ' class="ativo"' : ''}>${nome}</a>`).join('');
  return `${links}<a href="#" onclick="logout(); return false;">Sair</a>`;
}

function classeStatusAuditoria(status) {
  return { 'Planejada': 'badge-aud-planejada', 'Em execução': 'badge-aud-execucao', 'Concluída': 'badge-aud-concluida', 'Cancelada': 'badge-aud-cancelada' }[status] || 'badge-status';
}

// O servidor usa UTC; as telas exibem em America/Fortaleza (UTC-3).
const FUSO_HORARIO = 'America/Fortaleza';
const FORMATADOR_HORARIO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO_HORARIO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// Datas do SQLite vêm em UTC e sem 'Z'.
function dataDeUtc(valor) {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  if (valor === null || valor === undefined || valor === '') return null;
  let texto = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(texto)) texto = texto.replace(' ', 'T') + (texto.length === 16 ? ':00' : '') + 'Z';
  else if (/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(texto)) texto += 'Z';
  const d = new Date(texto);
  return Number.isNaN(d.getTime()) ? null : d;
}

function partesHorario(d) {
  const p = {};
  FORMATADOR_HORARIO.formatToParts(d).forEach((x) => { p[x.type] = x.value; });
  return p;
}

function formatarDataHora(valor) {
  const d = dataDeUtc(valor);
  if (!d) return '';
  const p = partesHorario(d);
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

// Prazos vêm como 'AAAA-MM-DD', sem fuso: só se inverte a ordem.
function formatarDiaIso(valor) {
  return /^\d{4}-\d{2}-\d{2}$/.test(valor || '') ? valor.split('-').reverse().join('/') : '';
}

function formatarData(valor) {
  const d = dataDeUtc(valor);
  if (!d) return '';
  const p = partesHorario(d);
  return `${p.day}/${p.month}/${p.year}`;
}
