// routes/auditorias.js — CRUD de Auditorias (Sprint VI): programa de auditoria de um órgão, que agrupa achados.
// Admin e auditor criam e editam; só o admin exclui (exclusão lógica, os achados são desvinculados, não excluídos).
const express = require('express');
const db = require('../db');
const autenticarToken = require('../middleware/auth');
const { exigirAdmin } = autenticarToken;
const { tratarErro, ErroRegra } = require('../middleware/erros');
const v = require('../services/validacao');
const auditoria = require('../services/auditoria');
const consultas = require('../services/consultas');
const regras = require('../services/regras');
const regrasAud = require('../services/regrasAuditoria');
const relogio = require('../services/relogio');
const { paraFortaleza } = require('../services/tempo');
const { normalizarBusca } = require('../services/texto');
const { montarCsv } = require('../services/csv');

const router = express.Router();
router.use(autenticarToken);

const ABERTOS_SQL = regras.STATUS_ABERTOS.map((s) => `'${s}'`).join(', ');
const SQL_AUDITORIA = `
  SELECT au.*, o.nome AS orgao_nome, o.tipo AS orgao_tipo, u.nome AS responsavel_nome,
    (SELECT COUNT(*) FROM achados a WHERE a.auditoria_id = au.id AND a.excluido_em IS NULL) AS total_achados,
    (SELECT COUNT(*) FROM achados a WHERE a.auditoria_id = au.id AND a.excluido_em IS NULL AND a.status IN (${ABERTOS_SQL})) AS achados_abertos
  FROM auditorias au
  JOIN orgaos o ON o.id = au.orgao_id
  JOIN usuarios u ON u.id = au.responsavel_id`;

const buscar = (id) => db.prepare(`${SQL_AUDITORIA} WHERE au.id = ? AND au.excluido = 0`).get(id);
const naoEncontrada = (res) => res.status(404).json({ sucesso: false, erro: 'Auditoria não encontrada.' });

// Registra, na trilha, o vínculo/desvínculo de um achado (na auditoria e no achado)
const auditarVinculo = (req, auditoriaId, achadoId, de, para) => auditoria.registrarVinculo({ usuarioId: req.usuario.id, auditoriaId, achadoId, de, para });

function validarOrgaoEResponsavel(dados) {
  if (!db.prepare('SELECT id FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(dados.orgao_id)) {
    return 'Órgão informado não existe.';
  }
  if (!db.prepare('SELECT id FROM usuarios WHERE id = ?').get(dados.responsavel_id)) return 'Responsável informado não existe.';
  return null;
}

function detalhar(id, perfil) {
  const a = buscar(id);
  if (!a) return null;
  return {
    ...a,
    transicoes_permitidas: regrasAud.transicoesPermitidas(a.status, perfil),
    indicadores: consultas.indicadoresAuditoria(id),
    achados: consultas.listarAchados('WHERE auditoria_id = ?', [id], { ordem: 'risco' }),
    linha_do_tempo: auditoria.listarDaAuditoria(id).slice(0, 40),
  };
}

router.post('/', (req, res) => {
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['titulo', 'escopo', 'periodo_inicio', 'periodo_fim', 'orgao_id', 'responsavel_id'],
      'Título, escopo, período (início e fim), órgão e responsável são obrigatórios.');
    const dados = v.validarAuditoria(corpo, { criacao: true });
    const problema = validarOrgaoEResponsavel(dados);
    if (problema) return res.status(400).json({ sucesso: false, erro: problema });

    const r = db.prepare(
      `INSERT INTO auditorias (orgao_id, titulo, escopo, periodo_inicio, periodo_fim, responsavel_id, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(dados.orgao_id, dados.titulo, dados.escopo, dados.periodo_inicio, dados.periodo_fim, dados.responsavel_id, relogio.agoraSql());
    const id = Number(r.lastInsertRowid);
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'criar', entidade: 'auditoria', entidadeId: id, depois: auditoria.estadoAuditoria(buscar(id)) });
    return res.status(201).json({ sucesso: true, mensagem: 'Auditoria cadastrada com sucesso!', auditoria: detalhar(id, req.usuario.perfil) });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao criar auditoria', 'Erro interno ao cadastrar auditoria.');
  }
});

router.get('/', (req, res) => {
  try {
    const f = v.filtrosAuditorias(req.query);
    const { pagina: paginaPedida, limite } = v.paginacao(req.query);
    const condicoes = ['au.excluido = 0'];
    const parametros = [];
    if (f.orgao_id !== undefined) { condicoes.push('au.orgao_id = ?'); parametros.push(f.orgao_id); }
    if (f.responsavel_id !== undefined) { condicoes.push('au.responsavel_id = ?'); parametros.push(f.responsavel_id); }
    if (f.status !== undefined) { condicoes.push('au.status = ?'); parametros.push(f.status); }
    if (f.q !== undefined) {
      const termo = `%${(db.buscaNormalizada ? normalizarBusca(f.q) : f.q).replace(/[\\%_]/g, '\\$&')}%`;
      const col = (n) => (db.buscaNormalizada ? `normalizar_busca(${n})` : n);
      condicoes.push(`(${col('au.titulo')} LIKE ? ESCAPE '\\' OR ${col('au.escopo')} LIKE ? ESCAPE '\\')`);
      parametros.push(termo, termo);
    }
    const where = `WHERE ${condicoes.join(' AND ')}`;
    const { total } = db.prepare(`SELECT COUNT(*) AS total FROM auditorias au ${where}`).get(...parametros);
    const paginas = Math.max(1, Math.ceil(total / limite));
    const pagina = Math.min(paginas, paginaPedida);
    const dados = db.prepare(`${SQL_AUDITORIA} ${where} ORDER BY au.periodo_inicio DESC, au.id DESC LIMIT ? OFFSET ?`)
      .all(...parametros, limite, (pagina - 1) * limite);
    return res.status(200).json({ sucesso: true, dados, total, pagina, paginas });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao listar auditorias', 'Erro interno ao listar auditorias.');
  }
});

// Usuários que podem responder por uma auditoria (só nome e área: sem e-mail nem perfil)
router.get('/responsaveis', (req, res) => {
  try {
    const dados = db.prepare('SELECT id, nome, area FROM usuarios ORDER BY nome COLLATE NOCASE').all();
    return res.status(200).json({ sucesso: true, dados });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao listar responsáveis', 'Erro interno ao listar responsáveis.');
  }
});

router.get('/:id', (req, res) => {
  try {
    const a = detalhar(v.idParam(req.params.id), req.usuario.perfil);
    if (!a) return naoEncontrada(res);
    return res.status(200).json({ sucesso: true, auditoria: a });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao buscar auditoria', 'Erro interno ao buscar auditoria.');
  }
});

router.put('/:id', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['titulo', 'escopo', 'periodo_inicio', 'periodo_fim', 'orgao_id', 'responsavel_id'],
      'Título, escopo, período (início e fim), órgão e responsável são obrigatórios.');
    const dados = v.validarAuditoria(corpo, { criacao: false });
    const existente = buscar(id);
    if (!existente) return naoEncontrada(res);

    if (dados.versao !== undefined && dados.versao !== existente.versao) {
      return res.status(409).json({
        sucesso: false,
        erro: 'Esta auditoria foi alterada por outra pessoa enquanto você a editava. Recarregue os dados atuais antes de salvar.',
        versao_atual: existente.versao, auditoria: detalhar(id, req.usuario.perfil),
      });
    }
    const problema = validarOrgaoEResponsavel(dados);
    if (problema) return res.status(400).json({ sucesso: false, erro: problema });

    const novoStatus = dados.status ?? existente.status;
    const justificativa = dados.sem_achados_justificativa === undefined ? existente.sem_achados_justificativa : dados.sem_achados_justificativa;
    const camposMudaram = ['titulo', 'escopo', 'periodo_inicio', 'periodo_fim', 'orgao_id', 'responsavel_id']
      .some((c) => dados[c] !== existente[c]) || justificativa !== existente.sem_achados_justificativa;
    // Estados finais: só a reabertura é possível; os demais campos ficam congelados
    if (regrasAud.estaEncerrada(existente.status) && camposMudaram) {
      throw new ErroRegra(`A auditoria está "${existente.status}": reabra-a (administrador) antes de alterar os dados.`);
    }
    if (dados.orgao_id !== existente.orgao_id && existente.total_achados > 0) {
      throw new ErroRegra('Não é possível trocar o órgão de uma auditoria que tem achados vinculados. Desvincule os achados antes.');
    }

    const motivo = regrasAud.validarTransicao(existente.status, novoStatus, {
      motivo: corpo.motivo, perfil: req.usuario.perfil, totalAchados: existente.total_achados,
      semAchadosJustificativa: justificativa, criticosSemPlano: consultas.criticosSemPlano(id),
    });

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE auditorias SET orgao_id = ?, titulo = ?, escopo = ?, periodo_inicio = ?, periodo_fim = ?, responsavel_id = ?, status = ?,
           sem_achados_justificativa = ?, atualizado_em = ?, versao = versao + 1 WHERE id = ?`
      ).run(dados.orgao_id, dados.titulo, dados.escopo, dados.periodo_inicio, dados.periodo_fim, dados.responsavel_id, novoStatus,
        justificativa, relogio.agoraSql(), id);
      auditoria.registrar({
        usuarioId: req.usuario.id, acao: 'editar', entidade: 'auditoria', entidadeId: id,
        antes: auditoria.estadoAuditoria(existente), depois: auditoria.estadoAuditoria(buscar(id)), motivo,
      });
      db.exec('COMMIT');
    } catch (erroTransacao) {
      db.exec('ROLLBACK');
      throw erroTransacao;
    }
    return res.status(200).json({ sucesso: true, mensagem: 'Auditoria atualizada com sucesso!', auditoria: detalhar(id, req.usuario.perfil) });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao atualizar auditoria', 'Erro interno ao atualizar auditoria.');
  }
});

// Exclusão lógica (somente admin): os achados são DESVINCULADOS, nunca excluídos
router.delete('/:id', exigirAdmin, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const existente = buscar(id);
    if (!existente) return naoEncontrada(res);
    const vinculados = db.prepare('SELECT id FROM achados WHERE auditoria_id = ?').all(id).map((a) => a.id);
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE achados SET auditoria_id = NULL WHERE auditoria_id = ?').run(id);
      db.prepare('UPDATE auditorias SET excluido = 1, atualizado_em = ?, versao = versao + 1 WHERE id = ?').run(relogio.agoraSql(), id);
      auditoria.registrar({
        usuarioId: req.usuario.id, acao: 'excluir', entidade: 'auditoria', entidadeId: id,
        antes: auditoria.estadoAuditoria(existente), depois: { excluido: true, achados_desvinculados: vinculados.length },
      });
      vinculados.forEach((achadoId) => auditoria.registrar({
        usuarioId: req.usuario.id, acao: 'editar', entidade: 'achado', entidadeId: achadoId, antes: { auditoria_id: id }, depois: { auditoria_id: null },
      }));
      db.exec('COMMIT');
    } catch (erroTransacao) {
      db.exec('ROLLBACK');
      throw erroTransacao;
    }
    return res.status(200).json({
      sucesso: true,
      mensagem: vinculados.length
        ? `Auditoria excluída. ${vinculados.length} achado(s) foram desvinculados e continuam cadastrados.`
        : 'Auditoria excluída com sucesso!',
    });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao excluir auditoria', 'Erro interno ao excluir auditoria.');
  }
});

// Vincula achados (do mesmo órgão) a uma auditoria que ainda não está encerrada
router.post('/:id/achados', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const corpo = v.corpoJson(req);
    const ids = corpo.achado_ids !== undefined
      ? (Array.isArray(corpo.achado_ids) && corpo.achado_ids.length > 0 && corpo.achado_ids.length <= 100
        ? corpo.achado_ids.map((x) => v.inteiroPositivo(x, 'Achado')) : null)
      : [v.inteiroPositivo(corpo.achado_id, 'Achado')];
    if (!ids) return res.status(400).json({ sucesso: false, erro: 'Informe achado_id ou uma lista achado_ids (de 1 a 100).' });
    const aud = buscar(id);
    if (!aud) return naoEncontrada(res);

    db.exec('BEGIN');
    try {
      for (const achadoId of [...new Set(ids)]) {
        const achado = db.prepare('SELECT id, orgao_id, auditoria_id FROM achados WHERE id = ? AND excluido_em IS NULL').get(achadoId);
        if (!achado) { const e = new ErroRegra(`Achado ${achadoId} não encontrado.`); e.status = 404; throw e; }
        if (achado.auditoria_id === id) continue; // já vinculado: nada a fazer
        regrasAud.validarVinculo(aud, achado.orgao_id);
        if (achado.auditoria_id !== null) {
          throw new ErroRegra(`O achado ${achadoId} já está vinculado a outra auditoria. Desvincule-o antes.`);
        }
        db.prepare('UPDATE achados SET auditoria_id = ? WHERE id = ?').run(id, achadoId);
        auditarVinculo(req, id, achadoId, null, id);
      }
      db.exec('COMMIT');
    } catch (erroTransacao) {
      db.exec('ROLLBACK');
      throw erroTransacao;
    }
    return res.status(200).json({ sucesso: true, mensagem: 'Achado(s) vinculado(s) à auditoria.', auditoria: detalhar(id, req.usuario.perfil) });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao vincular achados', 'Erro interno ao vincular achados.');
  }
});

router.delete('/:id/achados/:achadoId', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const achadoId = v.idParam(req.params.achadoId);
    const aud = buscar(id);
    if (!aud) return naoEncontrada(res);
    if (regrasAud.estaEncerrada(aud.status)) throw new ErroRegra(`Não é possível desvincular achados: a auditoria está "${aud.status}".`);
    const achado = db.prepare('SELECT id, auditoria_id FROM achados WHERE id = ? AND excluido_em IS NULL').get(achadoId);
    if (!achado || achado.auditoria_id !== id) return res.status(404).json({ sucesso: false, erro: 'Esse achado não está vinculado a esta auditoria.' });
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE achados SET auditoria_id = NULL WHERE id = ?').run(achadoId);
      auditarVinculo(req, id, achadoId, id, null);
      db.exec('COMMIT');
    } catch (erroTransacao) {
      db.exec('ROLLBACK');
      throw erroTransacao;
    }
    return res.status(200).json({ sucesso: true, mensagem: 'Achado desvinculado da auditoria.', auditoria: detalhar(id, req.usuario.perfil) });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao desvincular achado', 'Erro interno ao desvincular o achado.');
  }
});

// Dados do relatório da auditoria (a tela imprime; o texto narrativo da IA fica em /api/ia/relatorio-auditoria/:id)
router.get('/:id/relatorio', (req, res) => {
  try {
    const a = detalhar(v.idParam(req.params.id), req.usuario.perfil);
    if (!a) return naoEncontrada(res);
    return res.status(200).json({ sucesso: true, gerado_em: relogio.agoraSql(), auditoria: a });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao gerar relatório', 'Erro interno ao gerar o relatório da auditoria.');
  }
});

router.get('/:id/exportar.csv', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const aud = buscar(id);
    if (!aud) return naoEncontrada(res);
    const achados = consultas.listarAchados('WHERE auditoria_id = ?', [id], { ordem: 'risco' });
    const cabecalho = ['Auditoria', 'ID', 'Título', 'Severidade', 'Status', 'Órgão', 'Criado em', 'Prazo limite', 'Dias de atraso', 'Risco', 'Planos concluídos', 'Planos'];
    const linhas = achados.map((a) => [
      aud.titulo, a.id, a.titulo, a.severidade, a.status, a.orgao_nome, paraFortaleza(a.criado_em),
      a.prazo_limite ? a.prazo_limite.split('-').reverse().join('/') : '', a.dias_atraso, a.risco, a.planos_concluidos, a.planos_total,
    ]);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="auditoria-${id}.csv"`);
    return res.status(200).send(montarCsv(cabecalho, linhas));
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao exportar CSV da auditoria', 'Erro interno ao exportar o CSV.');
  }
});

module.exports = router;
