// services/criteriosSeveridade.js — critérios usados para classificar a severidade de um achado.
// Espelho resumido de docs/ia/CRITERIOS_SEVERIDADE.md (um teste confere que os 5 critérios aparecem nos dois lugares).

const CRITERIOS = [
  { chave: 'valor', nome: 'Valor envolvido', descricao: 'quanto dinheiro público está em jogo (quanto maior e mais relevante para o orçamento do órgão, maior a severidade)' },
  { chave: 'dolo', nome: 'Indício de dolo', descricao: 'há sinal de intenção, fraude, direcionamento, conluio ou ocultação (e não apenas erro ou desorganização)' },
  { chave: 'erario', nome: 'Risco ao erário', descricao: 'possibilidade real de prejuízo financeiro, desvio, pagamento indevido ou perda de recursos' },
  { chave: 'reincidencia', nome: 'Reincidência', descricao: 'o problema se repete, já foi apontado antes ou é sistemático' },
  { chave: 'cidadao', nome: 'Impacto ao cidadão', descricao: 'o serviço público prestado à população é afetado ou há risco à saúde, à segurança ou a direitos' },
];

const DEFINICOES = {
  'Crítico': 'vários critérios graves ao mesmo tempo (valor alto, indício de dolo, risco concreto ao erário ou dano direto ao cidadão); exige ação imediata',
  'Alto': 'falha relevante de controle com risco claro ao erário ou ao serviço, sem indício evidente de dolo',
  'Médio': 'falha de controle com impacto moderado ou localizado, risco financeiro limitado, sem dano direto ao cidadão',
  'Baixo': 'falha formal, documental ou de baixo impacto, sem prejuízo financeiro nem efeito sobre o cidadão',
};

// Texto que entra no prompt
function textoCriterios() {
  return [
    'Critérios de severidade (avalie cada um):',
    ...CRITERIOS.map((c, i) => `${i + 1}. ${c.nome}: ${c.descricao}.`),
    'Níveis:',
    ...Object.entries(DEFINICOES).map(([nivel, texto]) => `- ${nivel}: ${texto}.`),
  ].join('\n');
}

module.exports = { CRITERIOS, DEFINICOES, textoCriterios };
