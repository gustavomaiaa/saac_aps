// O banco e a API usam UTC; a exibição usa America/Fortaleza (UTC-3, sem horário de verão).
const FUSO = 'America/Fortaleza';

const formatadorIso = new Intl.DateTimeFormat('sv-SE', {
  timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function paraFortaleza(utc) {
  if (utc === null || utc === undefined || utc === '') return '';
  const texto = String(utc).trim();
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(texto) ? `${texto.replace(' ', 'T')}${texto.length === 16 ? ':00' : ''}Z` : texto;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? texto : formatadorIso.format(d);
}

// Mês em Fortaleza (UTC-3 fixo), para o dashboard e a análise de padrões agruparem do mesmo jeito.
// 'coluna' vem sempre do código, nunca de entrada do usuário.
const mesFortalezaSql = (coluna) => `strftime('%Y-%m', ${coluna}, '-3 hours')`;

module.exports = { FUSO, paraFortaleza, mesFortalezaSql };
