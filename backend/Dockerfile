# syntax=docker/dockerfile:1
# Contexto de build: raiz do repositório (a tela Qualidade da IA lê docs/ia/avaliacao.json).

FROM node:22-bookworm-slim AS dependencias
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    SAAC_DB_PATH=/data/saac.db \
    SAAC_EM_DOCKER=1

# O volume nomeado herda o dono deste diretório na primeira montagem.
RUN mkdir /data && chown node:node /data

WORKDIR /app/backend
COPY --from=dependencias /app/backend/node_modules ./node_modules
COPY backend/package.json backend/*.js ./
COPY backend/memento ./memento
COPY backend/middleware ./middleware
COPY backend/routes ./routes
COPY backend/services ./services
COPY docs/ia/avaliacao.json /app/docs/ia/avaliacao.json

USER node
EXPOSE 3000

# A imagem slim não tem curl nem wget.
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "server.js"]
