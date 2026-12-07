// routes/planos.js — CRUD de Planos de ação (Sprint V). Um achado possui N planos.
//   GET/POST /api/achados/:id/planos     GET/PUT/DELETE /api/planos/:id
// A autenticação é aplicada por rota (o router é montado em /api e não pode afetar as demais).
const express = require('express');
const db = require('../db');
const autenticarToken = require('../middleware/auth');
const { tratarErro } = require('../middleware/erros');
const auditoria = require('../services/auditoria');
const v = require('../services/validacao');

const router = express.Router();

const naoEncontrado = (res, oque) => res.status(404).json({ sucesso: false, erro: `${oque} não encontrado.` });
const achadoAtivo = (id) => db.prepare('SELECT * FROM achados WHERE id = ? AND excluido_em IS NULL').get(id);

// Plano não excluído cujo achado também não foi excluído
function planoAtivo(id) {
  return db.prepare(
    `SELECT p.* FROM planos_acao p JOIN achados a ON a.id = p.achado_id
     WHERE p.id = ? AND p.excluido = 0 AND a.excluido_em IS NULL`
  ).get(id);
}

// Mesma regra dos achados: só quem criou o achado ou um administrador altera os planos dele
function podeAlterarPlanos(req, achado, res) {
  if (req.usuario.perfil === 'admin' || achado.criado_por_id === req.usuario.id) return true;
  res.status(403).json({
    sucesso: false,
    erro: 'Você não tem permissão para alterar os planos deste achado. Apenas o criador do achado ou um administrador pode fazê-lo.',
  });
  return false;
}

router.get('/achados/:id/planos', autenticarToken, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    if (!achadoAtivo(id)) return naoEncontrado(res, 'Achado');
    const planos = db.prepare('SELECT * FROM planos_acao WHERE achado_id = ? AND excluido = 0 ORDER BY prazo ASC, id ASC').all(id);
    return res.status(200).json({ sucesso: true, total: planos.length, planos });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao listar planos', 'Erro interno ao listar os planos de ação.');
  }
});

router.post('/achados/:id/planos', autenticarToken, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['descricao', 'responsavel', 'prazo'], 'Descrição, responsável e prazo são obrigatórios.');
    const dados = v.validarPlano(corpo, { statusObrigatorio: false });
    const achado = achadoAtivo(id);
    if (!achado) return naoEncontrado(res, 'Achado');
    if (!podeAlterarPlanos(req, achado, res)) return undefined;

    const r = db.prepare('INSERT INTO planos_acao (achado_id, descricao, responsavel, prazo, status) VALUES (?, ?, ?, ?, ?)')
      .run(id, dados.descricao, dados.responsavel, dados.prazo, dados.status);
    const plano = planoAtivo(Number(r.lastInsertRowid));
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'criar', entidade: 'plano', entidadeId: plano.id, depois: auditoria.estadoPlano(plano) });
    return res.status(201).json({ sucesso: true, mensagem: 'Plano de ação cadastrado com sucesso!', plano });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao criar plano', 'Erro interno ao cadastrar o plano de ação.');
  }
});

router.get('/planos/:id', autenticarToken, (req, res) => {
  try {
    const plano = planoAtivo(v.idParam(req.params.id));
    if (!plano) return naoEncontrado(res, 'Plano de ação');
    return res.status(200).json({ sucesso: true, plano });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao buscar plano', 'Erro interno ao buscar o plano de ação.');
  }
});

router.put('/planos/:id', autenticarToken, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['descricao', 'responsavel', 'prazo', 'status'], 'Descrição, responsável, prazo e status são obrigatórios.');
    const dados = v.validarPlano(corpo, { statusObrigatorio: true });
    const existente = planoAtivo(id);
    if (!existente) return naoEncontrado(res, 'Plano de ação');
    if (!podeAlterarPlanos(req, achadoAtivo(existente.achado_id), res)) return undefined;

    if (dados.versao !== undefined && dados.versao !== existente.versao) {
      return res.status(409).json({
        sucesso: false,
        erro: 'Este plano foi alterado por outra pessoa enquanto você o editava. Recarregue os planos antes de salvar.',
        versao_atual: existente.versao,
        plano: existente,
      });
    }
    db.prepare(
      `UPDATE planos_acao SET descricao = ?, responsavel = ?, prazo = ?, status = ?, atualizado_em = datetime('now'),
         versao = versao + 1 WHERE id = ?`
    ).run(dados.descricao, dados.responsavel, dados.prazo, dados.status, id);
    const plano = planoAtivo(id);
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'editar', entidade: 'plano', entidadeId: id, antes: auditoria.estadoPlano(existente), depois: auditoria.estadoPlano(plano) });
    return res.status(200).json({ sucesso: true, mensagem: 'Plano de ação atualizado com sucesso!', plano });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao atualizar plano', 'Erro interno ao atualizar o plano de ação.');
  }
});

router.delete('/planos/:id', autenticarToken, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const existente = planoAtivo(id);
    if (!existente) return naoEncontrado(res, 'Plano de ação');
    if (!podeAlterarPlanos(req, achadoAtivo(existente.achado_id), res)) return undefined;
    db.prepare("UPDATE planos_acao SET excluido = 1, atualizado_em = datetime('now'), versao = versao + 1 WHERE id = ?").run(id);
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'excluir', entidade: 'plano', entidadeId: id, antes: auditoria.estadoPlano(existente), depois: { excluido: true } });
    return res.status(200).json({ sucesso: true, mensagem: 'Plano de ação excluído com sucesso!' });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao excluir plano', 'Erro interno ao excluir o plano de ação.');
  }
});

module.exports = router;
