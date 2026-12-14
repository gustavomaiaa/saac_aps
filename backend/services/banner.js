// services/banner.js — texto impresso ao iniciar o servidor, com todos os grupos de rotas da API.
function linhasDeInicio(porta) {
  return [
    '',
    `🔐 SAAC API rodando em http://localhost:${porta}`,
    `   Health check: http://localhost:${porta}/api/health`,
    '   Auth:         POST /api/auth/cadastro | POST /api/auth/login | GET /api/auth/verify',
    '   Orgaos:       POST/GET /api/orgaos | GET /api/orgaos/ranking | GET /api/orgaos/:id/detalhe | GET/PUT/DELETE /api/orgaos/:id',
    '   Achados:      POST/GET /api/achados | GET /api/achados/exportar.csv | GET/PUT/DELETE /api/achados/:id',
    '                 GET /api/achados/:id/historico | POST /api/achados/:id/desfazer | GET /api/achados/:id/auditoria',
    '   Auditorias:   POST/GET /api/auditorias | GET /api/auditorias/responsaveis | GET/PUT/DELETE /api/auditorias/:id | POST /api/auditorias/:id/achados',
    '                 DELETE /api/auditorias/:id/achados/:achadoId | GET /api/auditorias/:id/relatorio | GET /api/auditorias/:id/exportar.csv',
    '   Planos:       GET/POST /api/achados/:id/planos | GET/PUT/DELETE /api/planos/:id',
    '   Dashboard:    GET /api/dashboard',
    '   IA local:     GET /api/ia/status | POST /api/ia/recomendacao | POST /api/ia/severidade | POST /api/ia/prazo-plano',
    '                 POST /api/ia/importar | POST /api/ia/importar/confirmar | POST /api/ia/perguntar | GET /api/ia/qualidade (admin)',
    '                 GET /api/ia/relatorio-auditoria/:id | GET /api/ia/semelhantes | GET /api/ia/padroes | POST /api/ia/uso/:id/resultado | GET /api/ia/metricas',
    '',
  ];
}

module.exports = { linhasDeInicio };
