// seed.js — dados de demonstração (npm run seed)
// Cria 1 usuário admin, 4 órgãos, 12 achados, planos de ação e 3 auditorias (Em execução, Concluída e Planejada), com datas relativas a hoje para que a demonstração
// sempre tenha achado atrasado, perto do vencimento, planos parciais e um órgão em cada classe de risco.
// Pode ser executado mais de uma vez: se o usuário de demonstração já existir, nada é duplicado.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');
const semelhantes = require('./services/semelhantes');
const regras = require('./services/regras');
const relogio = require('./services/relogio');
const auditoria = require('./services/auditoria');

const EMAIL_DEMO = 'admin@saac.demo';
const SENHA_DEMO = 'admin123';

if (db.prepare('SELECT id FROM usuarios WHERE email = ?').get(EMAIL_DEMO)) {
  console.log('ℹ️  Dados de demonstração já existem (usuário admin@saac.demo). Nada foi alterado.');
  process.exit(0);
}

const orgaosDemo = [
  { nome: 'Prefeitura Municipal de Vila Nova', tipo: 'Prefeitura' },
  { nome: 'Secretaria Municipal de Saúde', tipo: 'Secretaria' },
  { nome: 'Autarquia de Água e Esgoto', tipo: 'Autarquia' },
  { nome: 'Câmara Municipal de Vila Nova', tipo: 'Câmara Municipal' },
];

// Data e hora (UTC, formato do SQLite) de `dias` atrás
const ha = (dias) => `${relogio.somarDias(relogio.hoje(), -dias)} 13:00:00`;
// Dia (AAAA-MM-DD) daqui a `dias` (negativo = já passou)
const em = (dias) => relogio.somarDias(relogio.hoje(), dias);

// [órgão, título, descrição, severidade, status, recomendação, aberto há N dias, { resolvidoHa, motivo, planos }]
// plano: [descrição, responsável, criado há N dias, prazo em N dias, status]
// Resultado esperado: Prefeitura em Alto risco, Saúde em Médio risco, Autarquia e Câmara em Baixo risco.
const achadosDemo = [
  [0, 'Licitação sem documentação adequada', 'Três processos licitatórios foram conduzidos sem parecer jurídico e sem ata de abertura das propostas.', 'Crítico', 'Em aberto', null, 40],
  [0, 'Contratos sem designação de fiscal', 'Contratos de prestação de serviços vigentes não possuem fiscal formalmente designado.', 'Alto', 'Em análise', 'Designar formalmente fiscais de contrato e registrar o acompanhamento da execução.', 20, {
    planos: [
      ['Publicar portaria designando os fiscais', 'João Pereira', 18, -8, 'Concluído'],
      ['Treinar os fiscais designados', 'Maria Silva', 18, 12, 'Em andamento'],
      ['Criar modelo de relatório de fiscalização', 'Carla Souza', 18, -3, 'Pendente'],
    ],
  }],
  [0, 'Diárias de viagem sem comprovação', 'Pagamentos de diárias sem relatório de viagem e sem comprovantes de deslocamento.', 'Médio', 'Em aberto', null, 55],
  [0, 'Portal da transparência desatualizado', 'Informações de despesas publicadas com mais de 90 dias de atraso.', 'Baixo', 'Implementado', 'Estabelecer rotina mensal de atualização do portal com responsável definido.', 80, {
    resolvidoHa: 50,
    planos: [['Definir rotina mensal de publicação', 'Carla Souza', 75, -55, 'Concluído']],
  }],
  [0, 'Pagamento antes da liquidação da despesa', 'Identificados pagamentos realizados antes da etapa de liquidação.', 'Alto', 'Em aberto', null, 10],
  [1, 'Estoque de medicamentos sem controle', 'Ausência de controle formal de entrada e saída no almoxarifado de medicamentos.', 'Crítico', 'Em análise', 'Implantar controle de estoque com inventário periódico e conferência por amostragem.', 8, {
    planos: [['Implantar planilha de controle de entrada e saída', 'Ana Lima', 7, 6, 'Em andamento']],
  }],
  [1, 'Medicamentos vencidos armazenados', 'Lotes com validade expirada mantidos junto ao estoque disponível.', 'Alto', 'Em aberto', null, 12],
  [1, 'Escala de plantão sem registro de ponto', 'Profissionais em plantão sem registro de ponto eletrônico ou equivalente.', 'Médio', 'Em análise', null, 25, {
    planos: [
      ['Instalar registro de ponto nas unidades', 'Paulo Reis', 22, 10, 'Concluído'],
      ['Publicar norma de registro de plantão', 'Ana Lima', 22, 15, 'Concluído'],
    ],
  }],
  [1, 'Contratação emergencial recorrente', 'Mesmo fornecedor contratado de forma emergencial em três ocasiões seguidas.', 'Alto', 'Rejeitado', null, 65, {
    motivo: 'As três contratações decorreram de decisões judiciais distintas e documentadas.',
  }],
  [2, 'Manutenção de hidrômetros sem cronograma', 'Não há cronograma formal de manutenção preventiva dos hidrômetros.', 'Médio', 'Em análise', null, 15],
  [2, 'Inadimplência sem cobrança ativa', 'Débitos antigos de usuários sem ações de cobrança registradas.', 'Baixo', 'Implementado', 'Instituir rotina de cobrança administrativa.', 120, { resolvidoHa: 100 }],
  [3, 'Verbas indenizatórias sem prestação de contas', 'Verbas pagas a parlamentares sem a respectiva prestação de contas.', 'Alto', 'Em aberto', null, 45],
];

// Auditorias: [órgão, título, escopo, início (há N dias), fim (há N dias), estado, índices dos achados vinculados]
// Todas com achados do mesmo órgão; a concluída não tem Crítico "Em aberto" sem plano. A "Em execução" ainda tem um
// Crítico sem plano, então a demonstração mostra o bloqueio da conclusão.
const auditoriasDemo = [
  [0, 'Auditoria de contratos e licitações 2025', 'Licitações, contratos e pagamentos da Prefeitura no exercício de 2025.', 120, 10, 'Em execução', [0, 1, 2, 3, 4]],
  [1, 'Auditoria da gestão de medicamentos', 'Estoque, validade e escalas de plantão da Secretaria de Saúde.', 90, 15, 'Concluída', [5, 6, 7, 8]],
  [2, 'Auditoria de manutenção e cobrança 2026', 'Manutenção da rede e cobrança de débitos da Autarquia (planejada para o próximo trimestre).', -10, -70, 'Planejada', [9]],
];

db.exec('BEGIN');
try {
  const usuario = db.prepare(
    "INSERT INTO usuarios (nome, email, senha, area, perfil) VALUES (?, ?, ?, ?, 'admin')"
  ).run('Administrador Demo', EMAIL_DEMO, bcrypt.hashSync(SENHA_DEMO, 10), 'Compliance');
  const usuarioId = Number(usuario.lastInsertRowid);

  // Trilha de auditoria com a data em que cada ação "aconteceu"
  const auditar = (dados, quando) => {
    auditoria.registrar({ usuarioId, ...dados });
    db.prepare('UPDATE auditoria SET criado_em = ? WHERE id = last_insert_rowid()').run(quando);
  };

  const idsOrgaos = orgaosDemo.map((o) => {
    const id = Number(db.prepare('INSERT INTO orgaos (nome, tipo, criado_em) VALUES (?, ?, ?)').run(o.nome, o.tipo, ha(150)).lastInsertRowid);
    auditar({ acao: 'criar', entidade: 'orgao', entidadeId: id, depois: auditoria.estadoOrgao(o) }, ha(150));
    return id;
  });

  achadosDemo.forEach(([indice, titulo, descricao, severidade, status, recomendacao, idade, extra = {}]) => {
    const criadoEm = ha(idade);
    const mudouEm = ha(extra.resolvidoHa ?? Math.max(0, idade - 5));
    const achadoId = Number(db.prepare(
      `INSERT INTO achados (titulo, descricao, severidade, status, orgao_id, criado_por_id, recomendacao, criado_em,
         prazo_limite, resolvido_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(titulo, descricao, severidade, status, idsOrgaos[indice], usuarioId, recomendacao, criadoEm,
      regras.prazoLimite(severidade, criadoEm), status === 'Implementado' ? mudouEm : null,
      status === 'Em aberto' ? null : mudouEm).lastInsertRowid);

    const estado = { titulo, descricao, severidade, status: 'Em aberto', orgao_id: idsOrgaos[indice], recomendacao };
    auditar({ acao: 'criar', entidadeId: achadoId, depois: estado }, criadoEm);
    (extra.planos || []).forEach(([texto, responsavel, planoIdade, prazo, situacao]) => {
      const planoId = Number(db.prepare(
        'INSERT INTO planos_acao (achado_id, descricao, responsavel, prazo, status, criado_em) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(achadoId, texto, responsavel, em(prazo), situacao, ha(planoIdade)).lastInsertRowid);
      auditar({ acao: 'criar', entidade: 'plano', entidadeId: planoId,
        depois: { achado_id: achadoId, descricao: texto, responsavel, prazo: em(prazo), status: situacao } }, ha(planoIdade));
    });
    if (status !== 'Em aberto') {
      auditar({ acao: 'editar', entidadeId: achadoId, antes: estado, depois: { ...estado, status }, motivo: extra.motivo }, mudouEm);
    }
  });
  // Auditorias (Sprint VI) com os achados já criados (os índices seguem a ordem de achadosDemo)
  const idsAchados = db.prepare('SELECT id FROM achados ORDER BY id').all().map((r) => r.id);
  auditoriasDemo.forEach(([indice, titulo, escopo, inicio, fim, estado, vinculados]) => {
    const dadosAud = { orgao_id: idsOrgaos[indice], titulo, escopo, periodo_inicio: em(-inicio), periodo_fim: em(-fim), responsavel_id: usuarioId };
    const criadaHa = Math.max(inicio, 1);
    const audId = Number(db.prepare(
      `INSERT INTO auditorias (orgao_id, titulo, escopo, periodo_inicio, periodo_fim, responsavel_id, status, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(dadosAud.orgao_id, titulo, escopo, dadosAud.periodo_inicio, dadosAud.periodo_fim, usuarioId, estado, ha(criadaHa)).lastInsertRowid);
    auditar({ acao: 'criar', entidade: 'auditoria', entidadeId: audId, depois: auditoria.estadoAuditoria({ ...dadosAud, status: 'Planejada' }) }, ha(criadaHa));
    vinculados.forEach((i) => {
      db.prepare('UPDATE achados SET auditoria_id = ? WHERE id = ?').run(audId, idsAchados[i]);
      auditoria.registrarVinculo({ usuarioId, auditoriaId: audId, achadoId: idsAchados[i], de: null, para: audId });
      db.prepare('UPDATE auditoria SET criado_em = ? WHERE id IN (SELECT id FROM auditoria ORDER BY id DESC LIMIT 2)').run(ha(Math.max(criadaHa - 2, 0)));
    });
    const caminho = { 'Em execução': ['Em execução'], 'Concluída': ['Em execução', 'Concluída'], 'Planejada': [] }[estado];
    let anterior = 'Planejada';
    caminho.forEach((para, passo) => {
      auditar({
        acao: 'editar', entidade: 'auditoria', entidadeId: audId,
        antes: auditoria.estadoAuditoria({ ...dadosAud, status: anterior }), depois: auditoria.estadoAuditoria({ ...dadosAud, status: para }),
      }, ha(Math.max(criadaHa - 3 - passo * 20, 0)));
      anterior = para;
    });
  });
  db.exec('COMMIT');
} catch (erro) {
  db.exec('ROLLBACK');
  throw erro;
}

console.log('✅ Dados de demonstração criados: 1 usuário admin, 4 órgãos, 12 achados, planos de ação e 3 auditorias.');
console.log(`   Login: ${EMAIL_DEMO}  |  Senha: ${SENHA_DEMO}`);

// Embeddings para "achados semelhantes" (opcional: exige Ollama + nomic-embed-text)
semelhantes.reindexar().then((r) => {
  if (r.erro) console.log(`ℹ️  Embeddings não gerados (${r.erro}). Depois de iniciar o Ollama, rode: npm run embeddings`);
  else console.log(`✅ Embeddings gerados para ${r.gerados} achados.`);
});
