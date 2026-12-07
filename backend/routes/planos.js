// routes/planos.js — CRUD de Planos de ação (Sprint V). Um achado possui N planos.
//   GET/POST /api/achados/:id/planos     GET/PUT/DELETE /api/planos/:id
// A autenticação é aplicada por rota (o router é montado em /api e não pode afetar as demais).
const express = require('express');
const db = require('../db');
const autenticarToken = require('../middleware/auth');
const { tratarErro, ErroValidacao, ErroRegra } = require('../middleware/erros');
const auditoria = require('../services/auditoria');
const v = require('../services/validacao');
const regras = require('../services/regras');
const relogio = require('../services/relogio');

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

// Achado encerrado não recebe alterações nos planos: é preciso reabri-lo (assim "Implementado" continua coerente)
function exigirAchadoAberto(achado) {
  if (!regras.estaAberto(achado.status)) {
    throw new ErroRegra(`O achado está "${achado.status}": reabra o achado para alterar os planos de ação.`);
  }
}

// O prazo não pode ser anterior ao dia em que o plano foi criado
function exigirPrazoValido(prazo, diaCriacao) {
  if (prazo < diaCriacao) {
    throw new ErroValidacao(`O prazo não pode ser anterior à criação do plano (${diaCriacao.split('-').reverse().join('/')}).`);
  }
}

// Plano com a indicação de vencimento
const comSituacao = (plano) => ({ ...plano, ...regras.situacaoPlano(plano) });

// Progresso do achado e a sugestão (nunca automática) de movê-lo para Implementado
function resumoDoAchado(achadoId) {
  const { status } = achadoAtivo(achadoId);
  const { total, concluidos } = db.prepare(
    "SELECT COUNT(*) AS total, COALESCE(SUM(status = 'Concluído'), 0) AS concluidos FROM planos_acao WHERE achado_id = ? AND excluido = 0"
  ).get(achadoId);
  return { progresso: regras.progresso(total, concluidos), sugerir_implementado: regras.sugerirImplementado(status, total, concluidos) };
}

router.get('/achados/:id/planos', autenticarToken, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    if (!achadoAtivo(id)) return naoEncontrado(res, 'Achado');
    const planos = db.prepare('SELECT * FROM planos_acao WHERE achado_id = ? AND excluido = 0 ORDER BY prazo ASC, id ASC').all(id);
    return res.status(200).json({ sucesso: true, total: planos.length, planos: planos.map(comSituacao), ...resumoDoAchado(id) });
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
    exigirAchadoAberto(achado);
    exigirPrazoValido(dados.prazo, relogio.hoje());

    const r = db.prepare('INSERT INTO planos_acao (achado_id, descricao, responsavel, prazo, status, criado_em) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, dados.descricao, dados.responsavel, dados.prazo, dados.status, relogio.agoraSql());
    const plano = planoAtivo(Number(r.lastInsertRowid));
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'criar', entidade: 'plano', entidadeId: plano.id, depois: auditoria.estadoPlano(plano) });
    return res.status(201).json({ sucesso: true, mensagem: 'Plano de ação cadastrado com sucesso!', plano: comSituacao(plano), ...resumoDoAchado(id) });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao criar plano', 'Erro interno ao cadastrar o plano de ação.');
  }
});

router.get('/planos/:id', autenticarToken, (req, res) => {
  try {
    const plano = planoAtivo(v.idParam(req.params.id));
    if (!plano) return naoEncontrado(res, 'Plano de ação');
    return res.status(200).json({ sucesso: true, plano: comSituacao(plano) });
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
    const achado = achadoAtivo(existente.achado_id);
    if (!podeAlterarPlanos(req, achado, res)) return undefined;
    exigirAchadoAberto(achado);

    if (dados.versao !== undefined && dados.versao !== existente.versao) {
      return res.status(409).json({
        sucesso: false,
        erro: 'Este plano foi alterado por outra pessoa enquanto você o editava. Recarregue os planos antes de salvar.',
        versao_atual: existente.versao,
        plano: comSituacao(existente),
      });
    }
    exigirPrazoValido(dados.prazo, relogio.dia(existente.criado_em));
    db.prepare(
      `UPDATE planos_acao SET descricao = ?, responsavel = ?, prazo = ?, status = ?, atualizado_em = datetime('now'),
         versao = versao + 1 WHERE id = ?`
    ).run(dados.descricao, dados.responsavel, dados.prazo, dados.status, id);
    const plano = planoAtivo(id);
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'editar', entidade: 'plano', entidadeId: id, antes: auditoria.estadoPlano(existente), depois: auditoria.estadoPlano(plano) });
    return res.status(200).json({ sucesso: true, mensagem: 'Plano de ação atualizado com sucesso!', plano: comSituacao(plano), ...resumoDoAchado(plano.achado_id) });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao atualizar plano', 'Erro interno ao atualizar o plano de ação.');
  }
});

router.delete('/planos/:id', autenticarToken, (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const existente = planoAtivo(id);
    if (!existente) return naoEncontrado(res, 'Plano de ação');
    const achado = achadoAtivo(existente.achado_id);
    if (!podeAlterarPlanos(req, achado, res)) return undefined;
    exigirAchadoAberto(achado);
    db.prepare("UPDATE planos_acao SET excluido = 1, atualizado_em = datetime('now'), versao = versao + 1 WHERE id = ?").run(id);
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'excluir', entidade: 'plano', entidadeId: id, antes: auditoria.estadoPlano(existente), depois: { excluido: true } });
    return res.status(200).json({ sucesso: true, mensagem: 'Plano de ação excluído com sucesso!', ...resumoDoAchado(existente.achado_id) });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao excluir plano', 'Erro interno ao excluir o plano de ação.');
  }
});

module.exports = router;
