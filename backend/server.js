require('dotenv').config();
const { validarConfiguracao } = require('./config');

try {
  validarConfiguracao();
} catch (erro) {
  console.error(`
❌ Configuração inválida:
${erro.message}
`);
  process.exit(1);
}

const express = require('express');
const db = require('./db');
const cors = require('cors');
const helmet = require('helmet');
const authRoutes = require('./routes/auth');
const orgaosRoutes = require('./routes/orgaos');
const achadosRoutes = require('./routes/achados');
const auditoriasRoutes = require('./routes/auditorias');
const dashboardRoutes = require('./routes/dashboard');
const iaRoutes = require('./routes/ia');
const iaImportacaoRoutes = require('./routes/iaImportacao');
const iaPerguntasRoutes = require('./routes/iaPerguntas');
const planosRoutes = require('./routes/planos');
const { rotaNaoEncontrada, tratadorGlobal } = require('./middleware/erros');

const { linhasDeInicio } = require('./services/banner');
const app = express();
const PORT = process.env.PORT || 3000;

// Atrás do nginx, req.ip seria o do proxy e os limites por IP valeriam para todos os usuários juntos.
const saltosDeProxy = Number(process.env.TRUST_PROXY);
if (Number.isInteger(saltosDeProxy) && saltosDeProxy > 0) app.set('trust proxy', saltosDeProxy);

app.use(helmet());

// CORS_ORIGIN aceita várias origens, separadas por vírgula.
const origensPermitidas = (process.env.CORS_ORIGIN || 'http://localhost:5500,http://127.0.0.1:5500,http://localhost:8080')
  .split(',').map((o) => o.trim()).filter(Boolean);
app.use(cors({
  origin(origem, callback) {
    // sem Origin (curl, testes, servidor-servidor) não é requisição de navegador: permitido
    if (!origem || origensPermitidas.includes(origem)) return callback(null, true);
    return callback(null, false); // sem cabeçalhos CORS: o navegador bloqueia
  },
}));
app.use(express.json({ limit: '100kb' }));

app.use('/api/auth', authRoutes);
app.use('/api/orgaos', orgaosRoutes);
app.use('/api/auditorias', auditoriasRoutes);
app.use('/api/achados', achadosRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/ia/importar', iaImportacaoRoutes);
app.use('/api/ia/perguntar', iaPerguntasRoutes);
app.use('/api/ia', iaRoutes);
app.use('/api', planosRoutes);

app.get('/api/health', (req, res) => {
  let banco = 'ok';
  try {
    db.prepare('SELECT 1 FROM usuarios LIMIT 1').get();
  } catch (erro) {
    console.error('Healthcheck: banco indisponível:', erro.message);
    banco = 'indisponivel';
  }
  const ok = banco === 'ok';
  res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'erro', servico: 'SAAC API', versao: require('./package.json').version, banco });
});

app.use(rotaNaoEncontrada);
app.use(tratadorGlobal);

// Os testes importam o app sem abrir a porta.
if (require.main === module) app.listen(PORT, () => {
  linhasDeInicio(PORT).forEach((linha) => console.log(linha));
});

module.exports = app;
