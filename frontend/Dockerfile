# syntax=docker/dockerfile:1
# Contexto de build: raiz do repositório.
FROM nginxinc/nginx-unprivileged:stable-alpine

COPY docker/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY docker/nginx/cabecalhos.conf /etc/nginx/saac-cabecalhos.conf
COPY frontend/*.html /usr/share/nginx/html/
COPY frontend/css /usr/share/nginx/html/css
COPY frontend/js /usr/share/nginx/html/js

# Só na imagem: aponta a API para a mesma origem, atendida pelo proxy em /api.
USER root
RUN rm -f /usr/share/nginx/html/50x.html /usr/share/nginx/html/index.html \
 && sed -i "1i window.SAAC_API_URL = '/api';" /usr/share/nginx/html/js/config.js
USER nginx

EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=5 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/login.html"]
