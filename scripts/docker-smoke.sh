#!/usr/bin/env bash
# Teste de fumaça do docker-compose: sobe tudo sem Ollama, exercita a API pelo nginx, confere a persistência e derruba.
# Uso: bash scripts/docker-smoke.sh   (precisa de docker, curl e node; SMOKE_PORTA muda a porta, padrão 18080)
set -euo pipefail

cd "$(dirname "$0")/.."

PROJETO=saac-smoke
PORTA="${SMOKE_PORTA:-18080}"
URL="http://127.0.0.1:${PORTA}"
TMP="$(mktemp -d)"
ENV_FILE="$TMP/smoke.env"
# No Git Bash o docker é um programa Windows e precisa do caminho no formato C:/...
command -v cygpath >/dev/null && ENV_FILE="$(cygpath -m "$ENV_FILE")"

dc() { docker compose -p "$PROJETO" --env-file "$ENV_FILE" "$@"; }

limpar() {
  codigo=$?
  if [ "$codigo" -ne 0 ]; then
    echo "----- logs dos containers -----"
    dc logs --tail 60 || true
  fi
  echo "== derrubando"
  dc down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$TMP"
  [ "$codigo" -eq 0 ] && echo "FUMAÇA OK" || echo "FUMAÇA FALHOU"
}
trap limpar EXIT

ok() { echo "  ok  $1"; }
falha() { echo "  FALHOU  $1"; [ -n "${CORPO:-}" ] && echo "          resposta: $CORPO"; exit 1; }

TOKEN=""
STATUS=""
CORPO=""
# req MÉTODO CAMINHO [JSON] -> preenche STATUS e CORPO
req() {
  local args=(-sS -X "$1" -o "$TMP/corpo" -w '%{http_code}' -H 'Content-Type: application/json')
  [ -n "$TOKEN" ] && args+=(-H "Authorization: Bearer $TOKEN")
  if [ $# -ge 3 ]; then
    STATUS="$(printf '%s' "$3" | curl "${args[@]}" --data-binary @- "$URL$2")"
  else
    STATUS="$(curl "${args[@]}" "$URL$2")"
  fi
  CORPO="$(cat "$TMP/corpo")"
}
espera_status() { [ "$STATUS" = "$1" ] && ok "$2 ($STATUS)" || falha "$2: esperado $1, veio $STATUS"; }
# campo EXPRESSÃO -> avalia a expressão sobre o JSON de CORPO, em `r`
campo() { printf '%s' "$CORPO" | node -e "const r=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(String($1))"; }

echo "== o compose recusa subir sem segredos"
printf 'SAAC_PORTA=%s\n' "$PORTA" > "$ENV_FILE"
if saida="$(env -u JWT_SECRET -u CODIGO_CONVITE docker compose -p "$PROJETO" --env-file "$ENV_FILE" config -q 2>&1)"; then
  falha "o compose aceitou subir sem JWT_SECRET e CODIGO_CONVITE"
fi
grep -q "não definido" <<<"$saida" && ok "mensagem clara sem JWT_SECRET/CODIGO_CONVITE" || falha "mensagem inesperada: $saida"

cat >> "$ENV_FILE" <<EOF
JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
CODIGO_CONVITE=convite-do-teste
# Porta sem ninguém escutando: o teste não pode depender de um Ollama que exista na máquina.
OLLAMA_URL=http://host.docker.internal:9
EOF

echo "== build e subida"
inicio=$SECONDS
dc up -d --build --wait
ok "containers saudáveis em $((SECONDS - inicio)) s"
[ -z "$(dc ps -q ollama 2>/dev/null)" ] && ok "sem o profile ia, o Ollama não sobe" || falha "o serviço ollama subiu sem o profile"
[ "$(dc exec -T backend id -u | tr -d '\r')" != "0" ] && ok "backend roda sem root" || falha "backend roda como root"
[ "$(dc exec -T frontend id -u | tr -d '\r')" != "0" ] && ok "frontend roda sem root" || falha "frontend roda como root"

echo "== frontend e proxy"
req GET /api/health
espera_status 200 "GET /api/health pelo nginx"
[ "$(campo 'r.banco')" = "ok" ] && ok "health informa banco ok" || falha "health sem banco ok"
req GET /login.html
espera_status 200 "GET /login.html"
curl -sS -D "$TMP/cabecalhos" -o "$TMP/config.js" "$URL/js/config.js"
grep -qi '^content-security-policy:' "$TMP/cabecalhos" && ok "Content-Security-Policy presente" || falha "sem Content-Security-Policy"
grep -qi '^x-content-type-options: nosniff' "$TMP/cabecalhos" && ok "X-Content-Type-Options presente" || falha "sem X-Content-Type-Options"
grep -qi '^cache-control: no-cache' "$TMP/cabecalhos" && ok "estáticos com revalidação de cache" || falha "sem Cache-Control nos estáticos"
grep -q "SAAC_API_URL = '/api'" "$TMP/config.js" && ok "frontend usa /api na mesma origem" || falha "config.js não aponta para /api"

echo "== seed e login"
dc exec -T backend node seed.js
req POST /api/auth/login '{"email":"admin@saac.demo","senha":"admin123"}'
espera_status 200 "login com o admin do seed"
TOKEN="$(campo 'r.token')"
ADMIN_ID="$(campo 'r.usuario.id')"

echo "== fluxo pela API"
req GET /api/dashboard
espera_status 200 "dashboard inicial"
antes="$CORPO"

req POST /api/orgaos '{"nome":"Orgao do teste de fumaca","tipo":"Secretaria"}'
espera_status 201 "criar órgão"
ORGAO="$(campo 'r.orgao.id')"

req POST /api/auditorias "{\"orgao_id\":$ORGAO,\"titulo\":\"Auditoria do teste de fumaca\",\"escopo\":\"Escopo de teste\",\"periodo_inicio\":\"2026-01-01\",\"periodo_fim\":\"2026-06-30\",\"responsavel_id\":$ADMIN_ID}"
espera_status 201 "criar auditoria"
AUDITORIA="$(campo 'r.auditoria.id')"

req POST /api/achados "{\"titulo\":\"Achado do teste de fumaca\",\"descricao\":\"Criado pelo script de fumaca.\",\"severidade\":\"Alto\",\"orgao_id\":$ORGAO,\"auditoria_id\":$AUDITORIA}"
espera_status 201 "criar achado vinculado à auditoria"
ACHADO="$(campo 'r.achado.id')"

req POST "/api/achados/$ACHADO/planos" '{"descricao":"Plano do teste de fumaca","responsavel":"Equipe de teste","prazo":"2099-12-31"}'
espera_status 201 "criar plano de ação"

req GET /api/dashboard
espera_status 200 "dashboard depois do cadastro"
[ "$CORPO" != "$antes" ] && ok "o dashboard reflete os novos registros" || falha "o dashboard não mudou"

conferir_dados() {
  req GET "/api/achados/$ACHADO"
  espera_status 200 "achado $ACHADO $1"
  [ "$(campo '(r.achado || r).titulo')" = "Achado do teste de fumaca" ] && ok "título preservado $1" || falha "título diferente $1"
  req GET "/api/achados/$ACHADO/planos"
  espera_status 200 "planos $1"
  grep -q "Plano do teste de fumaca" <<<"$CORPO" && ok "plano preservado $1" || falha "plano sumiu $1"
  req GET "/api/auditorias/$AUDITORIA"
  espera_status 200 "auditoria $AUDITORIA $1"
}

echo "== persistência após reiniciar"
dc restart
dc up -d --wait
conferir_dados "após restart"

echo "== persistência após recriar os containers"
dc down
dc up -d --wait
conferir_dados "após down e up"

echo "== IA sem Ollama"
req POST /api/ia/severidade '{"titulo":"Pagamento sem empenho","descricao":"Despesa paga sem nota de empenho previa."}'
espera_status 503 "sugestão de severidade sem Ollama"
grep -qi "ollama" <<<"$(campo 'r.erro')" && ok "mensagem do 503 cita o Ollama: $(campo 'r.erro')" || falha "503 sem mensagem clara"
req GET /api/ia/status
espera_status 200 "GET /api/ia/status"
[ "$(campo 'r.disponivel')" = "false" ] && ok "status informa IA indisponível" || falha "status deveria informar IA indisponível"
