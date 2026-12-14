// routes/orgaos.js — CRUD de Orgaos (Sprint IV)
// Um Orgao possui varios Achados (relacao 1:N, igual ao exemplo
// "Professor x Disciplina" dado pelo professor).
const express = require('express');
const db = require('../db');
const autenticarToken = require('../middleware/auth');
const { exigirAdmin } = autenticarToken;
const { tratarErro } = require('../middleware/erros');
const v = require('../services/validacao');
const auditoria = require('../services/auditoria');
const consultas = require('../services/consultas');
const regras = require('../services/regras');

// Registra na trilha de auditoria o que foi feito com um órgão
const auditarOrgao = (req, acao, id, antes, depois) => auditoria.registrar({
  usuarioId: req.usuario.id, acao, entidade: 'orgao', entidadeId: id,
  antes: antes && auditoria.estadoOrgao(antes), depois,
});

const router = express.Router();
router.use(autenticarToken);

// Criar, editar e excluir órgãos: somente administradores (leitura liberada para qualquer usuário autenticado)
router.post('/', exigirAdmin, (req, res) => {
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['nome', 'tipo'], 'Nome e tipo são obrigatórios.');
    const { nome, tipo } = v.validarOrgao(corpo);
    const resultado = db.prepare('INSERT INTO orgaos (nome, tipo) VALUES (?, ?)').run(nome, tipo);
    const orgao = db.prepare('SELECT * FROM orgaos WHERE id = ?').get(resultado.lastInsertRowid);
    auditarOrgao(req, 'criar', orgao.id, null, auditoria.estadoOrgao(orgao));
    return res.status(201).json({ sucesso: true, mensagem: 'Órgão cadastrado com sucesso!', orgao });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao criar órgão', 'Erro interno ao cadastrar órgão.');
  }
});

router.get('/', (req, res) => {
  try {
    const orgaos = db.prepare(
      `SELECT o.*, COUNT(a.id) AS total_achados
       FROM orgaos o LEFT JOIN achados a ON a.orgao_id = o.id AND a.excluido_em IS NULL
       WHERE o.excluido_em IS NULL
       GROUP BY o.id ORDER BY o.nome ASC`
    ).all();
    const indices = new Map(consultas.indicesOrgaos().map((o) => [o.id, o]));
    return res.status(200).json({
      sucesso: true,
      orgaos: orgaos.map((o) => ({ ...o, indice: indices.get(o.id).indice, classificacao: indices.get(o.id).classificacao })),
    });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao listar órgãos', 'Erro interno ao listar órgãos.');
  }
});

// Ranking de conformidade (declarado antes de '/:id' para não ser confundido com um id)
router.get('/ranking', (req, res) => {
  try {
    return res.status(200).json({ sucesso: true, ranking: consultas.rankingOrgaos() });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao calcular o ranking', 'Erro interno ao calcular o ranking.');
  }
});

// Detalhe do órgão: indicadores de conformidade, achados abertos e linha do tempo
router.get('/:id/detalhe', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const orgao = db.prepare('SELECT * FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!orgao) return res.status(404).json({ sucesso: false, erro: 'Órgão não encontrado.' });
    const filtro = `WHERE orgao_id = ? AND status IN (${regras.STATUS_ABERTOS.map(() => '?').join(', ')})`;
    return res.status(200).json({
      sucesso: true,
      orgao,
      indicadores: consultas.rankingOrgaos().find((o) => o.id === id),
      achados_abertos: consultas.listarAchados(filtro, [id, ...regras.STATUS_ABERTOS], { ordem: 'risco' }),
      linha_do_tempo: consultas.linhaDoTempo(id),
    });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao detalhar órgão', 'Erro interno ao detalhar o órgão.');
  }
});

router.get('/:id', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const orgao = db.prepare('SELECT * FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!orgao) return res.status(404).json({ sucesso: false, erro: 'Órgão não encontrado.' });
    return res.status(200).json({ sucesso: true, orgao });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao buscar órgão', 'Erro interno ao buscar órgão.');
  }
});

router.put('/:id', exigirAdmin, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['nome', 'tipo'], 'Nome e tipo são obrigatórios.');
    const { nome, tipo } = v.validarOrgao(corpo);
    const existente = db.prepare('SELECT * FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!existente) return res.status(404).json({ sucesso: false, erro: 'Órgão não encontrado.' });
    db.prepare('UPDATE orgaos SET nome = ?, tipo = ? WHERE id = ?').run(nome, tipo, id);
    const orgao = db.prepare('SELECT * FROM orgaos WHERE id = ?').get(id);
    auditarOrgao(req, 'editar', id, existente, auditoria.estadoOrgao(orgao));
    return res.status(200).json({ sucesso: true, mensagem: 'Órgão atualizado com sucesso!', orgao });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao atualizar órgão', 'Erro interno ao atualizar órgão.');
  }
});

router.delete('/:id', exigirAdmin, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const existente = db.prepare('SELECT * FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!existente) return res.status(404).json({ sucesso: false, erro: 'Órgão não encontrado.' });
    const vinculados = db.prepare(
      'SELECT COUNT(*) AS total, SUM(CASE WHEN excluido_em IS NULL THEN 1 ELSE 0 END) AS ativos FROM achados WHERE orgao_id = ?'
    ).get(id);
    if (vinculados.ativos > 0) {
      return res.status(409).json({
        sucesso: false,
        erro: `Não é possível excluir: existem ${vinculados.ativos} achado(s) vinculado(s) a este órgão.`,
      });
    }
    const auditorias = db.prepare(
      'SELECT COUNT(*) AS total, SUM(CASE WHEN excluido = 0 THEN 1 ELSE 0 END) AS ativas FROM auditorias WHERE orgao_id = ?'
    ).get(id);
    if (auditorias.ativas > 0) {
      return res.status(409).json({
        sucesso: false,
        erro: `Não é possível excluir: existem ${auditorias.ativas} auditoria(s) vinculada(s) a este órgão.`,
      });
    }
    // Todos os achados/auditorias já foram excluídos logicamente: continuam no banco (histórico/auditoria) e ainda
    // referenciam o órgão, então o órgão também é removido de forma lógica (some das listas e não aceita novos achados)
    if (vinculados.total > 0 || auditorias.total > 0) {
      db.prepare("UPDATE orgaos SET excluido_em = datetime('now') WHERE id = ?").run(id);
      auditarOrgao(req, 'excluir', id, existente, { excluido: true });
      return res.status(200).json({
        sucesso: true,
        mensagem: 'Órgão removido. Os achados já excluídos continuam preservados no histórico.',
      });
    }
    db.prepare('DELETE FROM orgaos WHERE id = ?').run(id);
    auditarOrgao(req, 'excluir', id, existente, { excluido: true });
    return res.status(200).json({ sucesso: true, mensagem: 'Órgão excluído com sucesso!' });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao excluir órgão', 'Erro interno ao excluir órgão.');
  }
});

module.exports = router;
