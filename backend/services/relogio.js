// Relógio injetável, para os testes fixarem a data atual.
const { FUSO } = require('./tempo');

let fonte = () => new Date();

const definirRelogio = (fn) => { fonte = fn || (() => new Date()); };
const agora = () => fonte();

// Formato do SQLite, em UTC: 'AAAA-MM-DD HH:MM:SS'.
const agoraSql = () => agora().toISOString().slice(0, 19).replace('T', ' ');

const formatadorDia = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });

// Dia em America/Fortaleza: depois das 21h locais, o dia em UTC já é o seguinte.
function dia(utc) {
  const instante = utc ? new Date(`${String(utc).replace(' ', 'T').replace(/Z$/, '')}Z`) : agora();
  return formatadorDia.format(instante);
}
const hoje = () => dia();

function somarDias(diaIso, quantidade) {
  const d = new Date(`${diaIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + quantidade);
  return d.toISOString().slice(0, 10);
}

// Quantos dias de `de` até `ate` (negativo se `ate` já passou)
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000);

module.exports = { definirRelogio, agora, agoraSql, dia, hoje, somarDias, diasEntre };
