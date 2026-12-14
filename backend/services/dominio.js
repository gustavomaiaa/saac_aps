// services/dominio.js — valores permitidos do domínio (fonte única, usada por validação e rotas)
const SEVERIDADES = ['Crítico', 'Alto', 'Médio', 'Baixo'];
const STATUS = ['Em aberto', 'Em análise', 'Implementado', 'Rejeitado'];
const TIPOS_ORGAO = ['Prefeitura', 'Secretaria', 'Autarquia', 'Câmara Municipal', 'Fundação'];
const AREAS = ['Educação', 'Saúde', 'Obras', 'Finanças', 'Administração', 'Compliance', 'Outra'];
const STATUS_PLANO = ['Pendente', 'Em andamento', 'Concluído'];

const PERFIS = ['admin', 'auditor'];

// Sprint VI: auditorias (programa de auditoria de um órgão)
const STATUS_AUDITORIA = ['Planejada', 'Em execução', 'Concluída', 'Cancelada'];

module.exports = { SEVERIDADES, STATUS, TIPOS_ORGAO, AREAS, STATUS_PLANO, PERFIS, STATUS_AUDITORIA };
