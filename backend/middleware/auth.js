const jwt = require('jsonwebtoken');
const db = require('../db');

function autenticarToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ sucesso: false, erro: 'Token não informado.' });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, usuario) => {
    if (err) {
      // Com 401 o frontend limpa a sessão e volta para o login.
      return res.status(401).json({ sucesso: false, erro: 'Token inválido ou expirado.' });
    }
    // O perfil vem do banco, não do token, para refletir mudanças de perfil e usuários removidos.
    const atual = db.prepare('SELECT perfil FROM usuarios WHERE id = ?').get(usuario.id);
    if (!atual) {
      return res.status(401).json({ sucesso: false, erro: 'Usuário do token não existe mais.' });
    }
    req.usuario = { ...usuario, perfil: atual.perfil };
    next();
  });
}

// Usar depois de autenticarToken.
function exigirAdmin(req, res, next) {
  if (!req.usuario || req.usuario.perfil !== 'admin') {
    return res.status(403).json({ sucesso: false, erro: 'Apenas administradores podem criar, editar ou excluir órgãos.' });
  }
  return next();
}

module.exports = autenticarToken;
module.exports.exigirAdmin = exigirAdmin;
