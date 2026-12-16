# Para e remove os containers do SAAC (inclusive o do Ollama). Os dados ficam nos volumes.
#   -ApagarDados  remove também os volumes: banco e modelos baixados
param([switch]$ApagarDados)

. (Join-Path $PSScriptRoot 'docker-comum.ps1')

Assert-DockerAberto
Assert-ArquivoEnv

$argumentos = @('--env-file', '.env', '--profile', 'ia', 'down', '--remove-orphans')
if ($ApagarDados) { $argumentos += '-v' }
docker compose @argumentos
if ($LASTEXITCODE -ne 0) { Stop-ComErro 'Falha ao parar os containers.' }

Write-Host ''
if ($ApagarDados) {
    Write-Host 'Containers, banco e modelos removidos.' -ForegroundColor Yellow
} else {
    Write-Host 'Containers removidos. O banco continua no volume.' -ForegroundColor Green
}
