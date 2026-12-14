// routes/achados.js — CRUD de Achados (Sprint IV)
// Cada Achado pertence a um Orgao (FK orgao_id) e registra quem o criou.
const express = require('express');
const db = require('../db');
const autenticarToken = require('../middleware/auth');
const { tratarErro, ErroRegra, ErroValidacao } = require('../middleware/erros');
const { Achado, persistencia } = require('../memento/achado');
const auditoria = require('../services/auditoria');
const semelhantes = require('../services/semelhantes');
const v = require('../services/validacao');
const regras = require('../services/regras');
const regrasAud = require('../services/regrasAuditoria');
const { montarCsv } = require('../services/csv');
const relogio = require('../services/relogio');
const consultas = require('../services/consultas');
const { paraFortaleza } = require('../services/tempo');
const { normalizarBusca } = require('../services/texto');

const router = express.Router();
router.use(autenticarToken);

// Regra: so o criador do achado ou um administrador pode editar, excluir e desfazer
function podeModificar(req, achado) {
  return req.usuario.perfil === 'admin' || achado.criado_por_id === req.usuario.id;
}
function negarPermissao(res, acao) {
  return res.status(403).json({
    sucesso: false,
    erro: `Você não tem permissão para ${acao}. Apenas o criador do achado ou um administrador pode fazê-lo.`,
  });
}

// Grava no banco o estado (campos editáveis) de um achado. O prazo limite acompanha a severidade (contado da
// abertura) e `resolvidoEm` só existe enquanto o achado está Implementado.
function gravarEstado(existente, estado, resolvidoEm) {
  const prazo = estado.severidade === existente.severidade && existente.prazo_limite
    ? existente.prazo_limite
    : regras.prazoLimite(estado.severidade, existente.criado_em);
  db.prepare(
    `UPDATE achados SET titulo = ?, descricao = ?, severidade = ?, status = ?, orgao_id = ?, recomendacao = ?,
       prazo_limite = ?, resolvido_em = ?, atualizado_em = datetime('now'), versao = versao + 1 WHERE id = ?`
  ).run(estado.titulo, estado.descricao, estado.severidade, estado.status, estado.orgao_id, estado.recomendacao,
    prazo, estado.status === 'Implementado' ? resolvidoEm : null, existente.id);
}

// Registro de auditoria que levou o achado ao status informado (para o motivo e a data da mudança)
function mudancaPara(achadoId, status) {
  return db.prepare(
    `SELECT motivo, criado_em FROM auditoria
     WHERE entidade = 'achado' AND entidade_id = ? AND acao = 'editar'
       AND json_extract(depois, '$.status') = ? AND json_extract(antes, '$.status') <> ?
     ORDER BY id DESC LIMIT 1`
  ).get(achadoId, status, status);
}

// Achado completo para o detalhe: indicadores + transições possíveis + motivo da situação atual
function detalhar(id) {
  const achado = consultas.buscarAchado(id);
  if (!achado) return null;
  return {
    ...achado,
    transicoes_permitidas: regras.TRANSICOES[achado.status],
    motivo_status: mudancaPara(id, achado.status)?.motivo ?? null,
  };
}

// Confere o vínculo de um achado com uma auditoria (existe, é do mesmo órgão, não está encerrada). Devolve a auditoria.
function auditoriaParaVinculo(auditoriaId, orgaoId) {
  const aud = db.prepare('SELECT id, orgao_id, status FROM auditorias WHERE id = ? AND excluido = 0').get(auditoriaId);
  if (!aud) throw new ErroValidacao('Auditoria informada não existe.');
  regrasAud.validarVinculo(aud, orgaoId);
  return aud;
}

router.post('/', (req, res) => {
  try {
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['titulo', 'descricao', 'severidade', 'orgao_id'], 'Título, descrição, severidade e órgão são obrigatórios.');
    const dados = v.validarAchado(corpo, { statusObrigatorio: false });

    const orgao = db.prepare('SELECT id FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(dados.orgao_id);
    if (!orgao) return res.status(400).json({ sucesso: false, erro: 'Órgão informado não existe.' });

    // Um achado nasce aberto: encerrar (Implementado/Rejeitado) só pela máquina de estados
    if (!regras.estaAberto(dados.status)) {
      throw new ErroRegra(`Um achado novo só pode começar como ${regras.STATUS_ABERTOS.join(' ou ')}.`);
    }

    // Sprint VI: vínculo opcional com uma auditoria (mesmo órgão, ainda não encerrada)
    const auditoriaId = dados.auditoria_id ?? null;
    if (auditoriaId !== null) auditoriaParaVinculo(auditoriaId, dados.orgao_id);

    const criadoEm = relogio.agoraSql();
    const resultado = db.prepare(
      `INSERT INTO achados (titulo, descricao, severidade, status, orgao_id, criado_por_id, recomendacao, criado_em, prazo_limite, auditoria_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(dados.titulo, dados.descricao, dados.severidade, dados.status, dados.orgao_id, req.usuario.id, dados.recomendacao ?? null,
      criadoEm, regras.prazoLimite(dados.severidade, criadoEm), auditoriaId);

    const achado = detalhar(Number(resultado.lastInsertRowid));
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'criar', entidadeId: achado.id, depois: auditoria.estadoAchado(achado) });
    if (auditoriaId !== null) auditoria.registrarVinculo({ usuarioId: req.usuario.id, auditoriaId, achadoId: achado.id, de: null, para: auditoriaId });
    semelhantes.atualizarEmbeddingEmSegundoPlano(achado.id); // não bloqueia nem falha se a IA estiver fora

    return res.status(201).json({ sucesso: true, mensagem: 'Achado cadastrado com sucesso!', achado });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao criar achado', 'Erro interno ao cadastrar achado.');
  }
});

// Monta o WHERE a partir dos filtros (já validados) da query string (usado na listagem e no CSV)
function montarFiltros(query) {
  const f = v.filtrosAchados(query);
  const condicoes = [];
  const parametros = [];
  if (f.orgao_id !== undefined) { condicoes.push('orgao_id = ?'); parametros.push(f.orgao_id); }
  if (f.status !== undefined) { condicoes.push('status = ?'); parametros.push(f.status); }
  if (f.severidade !== undefined) { condicoes.push('severidade = ?'); parametros.push(f.severidade); }
  if (f.auditoria_id === 'sem') condicoes.push('auditoria_id IS NULL');
  else if (f.auditoria_id !== undefined) { condicoes.push('auditoria_id = ?'); parametros.push(f.auditoria_id); }
  if (f.q !== undefined) {
    // Sem acento e sem diferença de maiúsculas (normalizar_busca, definida em db.js); % e _ são buscados literalmente
    const normalizado = db.buscaNormalizada ? normalizarBusca(f.q) : f.q;
    const termo = '%' + normalizado.replace(/[\\%_]/g, '\\$&') + '%';
    const coluna = (nome) => (db.buscaNormalizada ? `normalizar_busca(${nome})` : nome);
    condicoes.push(`(${coluna('titulo')} LIKE ? ESCAPE '\\' OR ${coluna('descricao')} LIKE ? ESCAPE '\\')`);
    parametros.push(termo, termo);
  }
  if (f.atrasados) {
    const filtro = consultas.filtroAtrasados();
    condicoes.push(filtro.sql);
    parametros.push(filtro.parametro);
  }
  return { whereSql: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', parametros, ordem: f.ordem };
}

router.get('/', (req, res) => {
  try {
    const { whereSql, parametros, ordem } = montarFiltros(req.query);
    const { pagina: paginaPedida, limite } = v.paginacao(req.query);
    const { total } = db.prepare(`SELECT COUNT(*) AS total FROM vw_achados_detalhados ${whereSql}`).get(...parametros);
    const paginas = Math.max(1, Math.ceil(total / limite));
    const pagina = Math.min(paginas, paginaPedida);

    const dados = consultas.listarAchados(whereSql, parametros, { ordem, limite, offset: (pagina - 1) * limite });

    return res.status(200).json({ sucesso: true, dados, total, pagina, paginas });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao listar achados', 'Erro interno ao listar achados.');
  }
});

// Exportação CSV (UTF-8 com BOM, separador ';'), respeitando os mesmos filtros da listagem
// IMPORTANTE: declarada antes de '/:id' para não ser confundida com um id.
router.get('/exportar.csv', (req, res) => {
  try {
    const { whereSql, parametros, ordem } = montarFiltros(req.query);
    const achados = consultas.listarAchados(whereSql, parametros, { ordem });

    const cabecalho = ['ID', 'Título', 'Descrição', 'Severidade', 'Status', 'Recomendação', 'Órgão', 'Criado por', 'Criado em', 'Prazo limite', 'Dias de atraso', 'Auditoria'];
    const linhas = achados.map((a) => [
      a.id, a.titulo, a.descricao, a.severidade, a.status, a.recomendacao, a.orgao_nome, a.criado_por_nome, paraFortaleza(a.criado_em),
      a.prazo_limite ? a.prazo_limite.split('-').reverse().join('/') : '', a.dias_atraso, a.auditoria_titulo,
    ]);
    const csv = montarCsv(cabecalho, linhas);

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="achados.csv"');
    return res.status(200).send(csv);
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao exportar CSV', 'Erro interno ao exportar o CSV.');
  }
});

router.get('/:id', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const achado = detalhar(id);
    if (!achado) return res.status(404).json({ sucesso: false, erro: 'Achado não encontrado.' });
    return res.status(200).json({ sucesso: true, achado });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao buscar achado', 'Erro interno ao buscar achado.');
  }
});

router.put('/:id', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const corpo = v.corpoJson(req);
    v.exigir(corpo, ['titulo', 'descricao', 'severidade', 'orgao_id', 'status'], 'Título, descrição, severidade, órgão e status são obrigatórios.');
    const dados = v.validarAchado(corpo, { statusObrigatorio: true });

    const existente = db.prepare('SELECT * FROM achados WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!existente) return res.status(404).json({ sucesso: false, erro: 'Achado não encontrado.' });
    if (!podeModificar(req, existente)) return negarPermissao(res, 'editar este achado');

    // Controle de edição concorrente: se o cliente informou a versão que viu e ela mudou, outra pessoa editou antes
    if (dados.versao !== undefined && dados.versao !== existente.versao) {
      return res.status(409).json({
        sucesso: false,
        erro: 'Este achado foi alterado por outra pessoa enquanto você o editava. Recarregue os dados atuais antes de salvar para não sobrescrever as alterações dela.',
        versao_atual: existente.versao,
        achado: detalhar(id),
      });
    }

    const orgao = db.prepare('SELECT id FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(dados.orgao_id);
    if (!orgao) return res.status(400).json({ sucesso: false, erro: 'Órgão informado não existe.' });

    // Sprint VI: vínculo com a auditoria (undefined = não enviado, mantém; null = desvincula). O achado só fica numa auditoria
    // do MESMO órgão, e uma auditoria encerrada não recebe nem perde achados.
    const auditoriaDestino = dados.auditoria_id === undefined ? existente.auditoria_id : dados.auditoria_id;
    const mudouAuditoria = auditoriaDestino !== existente.auditoria_id;
    if (mudouAuditoria && existente.auditoria_id !== null) {
      const atual = db.prepare('SELECT status FROM auditorias WHERE id = ?').get(existente.auditoria_id);
      if (atual && regrasAud.estaEncerrada(atual.status)) {
        throw new ErroRegra(`A auditoria deste achado está "${atual.status}": não é possível desvinculá-lo nem movê-lo.`);
      }
    }
    if (auditoriaDestino !== null) {
      if (mudouAuditoria) auditoriaParaVinculo(auditoriaDestino, dados.orgao_id);
      else if (db.prepare('SELECT orgao_id FROM auditorias WHERE id = ?').get(auditoriaDestino).orgao_id !== dados.orgao_id) {
        throw new ErroRegra('Este achado está vinculado a uma auditoria do órgão atual. Desvincule-o da auditoria antes de trocar o órgão.');
      }
    }

    // Máquina de estados: transição inválida = 409; falta de justificativa = 400
    const motivo = regras.validarTransicao(existente.status, dados.status, {
      motivo: corpo.motivo, planosPendentes: consultas.planosPendentes(id),
    });
    const resolvidoEm = existente.status === 'Implementado' ? existente.resolvido_em : relogio.agoraSql();

    // Memento: guarda um snapshot do estado atual ANTES de atualizar (permite desfazer)
    const originador = new Achado(existente);
    const historico = persistencia.carregar(db, existente.id, originador);
    db.exec('BEGIN');
    try {
      const memento = historico.registrar(`Antes da edição por ${req.usuario.nome}`);
      persistencia.gravar(db, existente.id, req.usuario.id, memento);
      originador.editar({
        titulo: dados.titulo, descricao: dados.descricao, severidade: dados.severidade, status: dados.status, orgao_id: dados.orgao_id,
        recomendacao: dados.recomendacao === undefined ? existente.recomendacao : dados.recomendacao,
      });
      gravarEstado(existente, originador.resumo(), resolvidoEm);
      auditoria.registrar({ usuarioId: req.usuario.id, acao: 'editar', entidadeId: existente.id, antes: auditoria.estadoAchado(existente), depois: auditoria.estadoAchado(originador.resumo()), motivo });
      if (mudouAuditoria) {
        db.prepare('UPDATE achados SET auditoria_id = ? WHERE id = ?').run(auditoriaDestino, existente.id);
        if (existente.auditoria_id !== null) auditoria.registrarVinculo({ usuarioId: req.usuario.id, auditoriaId: existente.auditoria_id, achadoId: existente.id, de: existente.auditoria_id, para: null });
        if (auditoriaDestino !== null) auditoria.registrarVinculo({ usuarioId: req.usuario.id, auditoriaId: auditoriaDestino, achadoId: existente.id, de: null, para: auditoriaDestino });
      }
      db.exec('COMMIT');
    } catch (erroTransacao) {
      db.exec('ROLLBACK');
      throw erroTransacao;
    }

    const achado = detalhar(id);
    semelhantes.removerEmbedding(existente.id); // texto mudou: o vetor antigo ficou obsoleto
    semelhantes.atualizarEmbeddingEmSegundoPlano(existente.id);

    return res.status(200).json({ sucesso: true, mensagem: 'Achado atualizado com sucesso!', achado });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao atualizar achado', 'Erro interno ao atualizar achado.');
  }
});

// Trilha de auditoria do achado: quem fez o quê e quando (inclui achados já excluídos)
router.get('/:id/auditoria', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const registros = auditoria.listarDoAchado(id); // inclui o que foi feito nos planos de ação
    if (registros.length === 0 && !db.prepare('SELECT id FROM achados WHERE id = ?').get(id)) {
      return res.status(404).json({ sucesso: false, erro: 'Achado não encontrado.' });
    }
    return res.status(200).json({ sucesso: true, total: registros.length, auditoria: registros });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao listar auditoria', 'Erro interno ao listar a auditoria.');
  }
});

// Histórico de edições (somente rótulo e data — o estado salvo nunca é exposto)
router.get('/:id/historico', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const existente = db.prepare('SELECT * FROM achados WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!existente) return res.status(404).json({ sucesso: false, erro: 'Achado não encontrado.' });
    const historico = persistencia.carregar(db, existente.id, new Achado(existente));
    const itens = historico.listar().reverse().map((m) => ({ rotulo: m.rotulo, criado_em: m.criadoEm }));
    return res.status(200).json({ sucesso: true, total: itens.length, historico: itens });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao listar histórico', 'Erro interno ao listar o histórico.');
  }
});

// Desfaz a última edição: restaura o último snapshot e grava no banco
router.post('/:id/desfazer', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const existente = db.prepare('SELECT * FROM achados WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!existente) return res.status(404).json({ sucesso: false, erro: 'Achado não encontrado.' });
    if (!podeModificar(req, existente)) return negarPermissao(res, 'desfazer edições deste achado');

    const originador = new Achado(existente);
    const historico = persistencia.carregar(db, existente.id, originador);
    if (historico.listar().length === 0) {
      return res.status(409).json({ sucesso: false, erro: 'Nada a desfazer.' });
    }

    db.exec('BEGIN');
    try {
      historico.desfazer();
      const restaurado = originador.resumo();
      // O desfazer volta ao estado anterior sem passar pelas transições, mas não pode criar um "Implementado" inconsistente
      if (restaurado.status === 'Implementado' && existente.status !== 'Implementado' && consultas.planosPendentes(id) > 0) {
        throw new ErroRegra('Não é possível desfazer: o achado voltaria a Implementado com planos de ação não concluídos.');
      }
      // O órgão do estado anterior pode ter sido removido (lógica ou fisicamente) depois da edição: não restaurar
      // o achado dentro de um órgão que não existe mais (ele ficaria fora do ranking e do índice de conformidade)
      if (!db.prepare('SELECT 1 FROM orgaos WHERE id = ? AND excluido_em IS NULL').get(restaurado.orgao_id)) {
        throw new ErroRegra('Não é possível desfazer: o órgão deste estado foi removido. Edite o achado manualmente e escolha um órgão existente.');
      }
      // O achado vinculado a uma auditoria precisa continuar no mesmo órgão dela
      if (existente.auditoria_id !== null
        && db.prepare('SELECT orgao_id FROM auditorias WHERE id = ?').get(existente.auditoria_id).orgao_id !== restaurado.orgao_id) {
        throw new ErroRegra('Não é possível desfazer: o órgão daquele estado é diferente do órgão da auditoria à qual o achado está vinculado.');
      }
      persistencia.removerUltimo(db, existente.id);
      const resolvidoEm = existente.status === 'Implementado'
        ? existente.resolvido_em
        : mudancaPara(id, 'Implementado')?.criado_em ?? relogio.agoraSql();
      gravarEstado(existente, restaurado, resolvidoEm);
      auditoria.registrar({ usuarioId: req.usuario.id, acao: 'restaurar', entidadeId: existente.id, antes: auditoria.estadoAchado(existente), depois: auditoria.estadoAchado(originador.resumo()) });
      db.exec('COMMIT');
    } catch (erroTransacao) {
      db.exec('ROLLBACK');
      throw erroTransacao;
    }

    const achado = detalhar(existente.id);
    semelhantes.removerEmbedding(existente.id); // texto mudou: o vetor antigo ficou obsoleto
    semelhantes.atualizarEmbeddingEmSegundoPlano(existente.id);
    return res.status(200).json({ sucesso: true, mensagem: 'Última edição desfeita com sucesso!', achado });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao desfazer edição', 'Erro interno ao desfazer a edição.');
  }
});

router.delete('/:id', (req, res) => {
  try {
    const id = v.idParam(req.params.id);
    const existente = db.prepare('SELECT * FROM achados WHERE id = ? AND excluido_em IS NULL').get(id);
    if (!existente) return res.status(404).json({ sucesso: false, erro: 'Achado não encontrado.' });
    if (!podeModificar(req, existente)) return negarPermissao(res, 'excluir este achado');
    // Exclusão lógica: o registro é preservado, apenas marcado como excluído
    db.prepare("UPDATE achados SET excluido_em = datetime('now') WHERE id = ?").run(id);
    auditoria.registrar({ usuarioId: req.usuario.id, acao: 'excluir', entidadeId: existente.id, antes: auditoria.estadoAchado(existente), depois: { excluido: true } });
    semelhantes.removerEmbedding(existente.id);
    return res.status(200).json({ sucesso: true, mensagem: 'Achado excluído com sucesso!' });
  } catch (erro) {
    return tratarErro(res, erro, 'Erro ao excluir achado', 'Erro interno ao excluir achado.');
  }
});

module.exports = router;
