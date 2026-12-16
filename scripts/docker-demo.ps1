# Recria o banco de demonstração (demo.db) no volume e sobe o SAAC usando ele. O saac.db não é tocado.
# Para voltar ao banco normal, rode docker-up.ps1.
#   -IA  usa o Ollama em container
param([switch]$IA)

. (Join-Path $PSScriptRoot 'docker-comum.ps1')

Assert-DockerAberto
Assert-ArquivoEnv

$envs = Get-ArgumentosEnv -IA:$IA
docker compose @envs build
if ($LASTEXITCODE -ne 0) { Stop-ComErro 'Falha ao construir as imagens.' }

# O demo.db não pode ser apagado com o backend usando o arquivo.
docker compose @envs stop backend
docker compose @envs run --rm --no-deps -T -e SAAC_DEMO_DB=/data/demo.db backend node demo.js
if ($LASTEXITCODE -ne 0) { Stop-ComErro 'Falha ao criar o banco de demonstração.' }

$envs = Get-ArgumentosEnv -IA:$IA -Demo
docker compose @envs up -d --wait
if ($LASTEXITCODE -ne 0) {
    Stop-ComErro 'Os containers não ficaram saudáveis. Veja o motivo com:  docker compose logs --tail 50'
}

Write-Host ''
Write-Host "SAAC em modo demonstração: $(Get-UrlSaac)" -ForegroundColor Green
Write-Host 'Login: admin@saac.demo   Senha: admin123'
Write-Host 'Para voltar ao banco normal: powershell -ExecutionPolicy Bypass -File scripts\docker-up.ps1'
