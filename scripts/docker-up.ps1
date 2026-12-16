# Sobe o SAAC em containers.
#   -IA        usa o Ollama em container (sem isso, usa o Ollama do computador)
#   -CriarEnv  cria o .env com JWT_SECRET e CODIGO_CONVITE aleatórios, se ele ainda não existir
param([switch]$IA, [switch]$CriarEnv)

. (Join-Path $PSScriptRoot 'docker-comum.ps1')

Assert-DockerAberto

if ($CriarEnv -and -not (Test-Path $ArquivoEnv)) {
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = New-Object byte[] 36
    $rng.GetBytes($bytes)
    $segredo = -join ($bytes[0..31] | ForEach-Object { $_.ToString('x2') })
    $convite = 'saac-' + (-join ($bytes[32..35] | ForEach-Object { $_.ToString('x2') }))
    $conteudo = [System.IO.File]::ReadAllText((Join-Path $Raiz '.env.docker.example'))
    $conteudo = $conteudo -replace '(?m)^JWT_SECRET=.*?(?=\r?$)', "JWT_SECRET=$segredo"
    $conteudo = $conteudo -replace '(?m)^CODIGO_CONVITE=.*?(?=\r?$)', "CODIGO_CONVITE=$convite"
    [System.IO.File]::WriteAllText($ArquivoEnv, $conteudo, (New-Object System.Text.UTF8Encoding $false))
    Write-Host "Arquivo .env criado. Código de convite para cadastrar usuários: $convite"
}

Assert-ArquivoEnv

$envs = Get-ArgumentosEnv -IA:$IA
docker compose @envs up -d --build --wait
if ($LASTEXITCODE -ne 0) {
    Stop-ComErro 'Os containers não ficaram saudáveis. Veja o motivo com:  docker compose logs --tail 50   (soluções comuns em docs\DOCKER.md)'
}

Write-Host ''
Write-Host "SAAC no ar: $(Get-UrlSaac)" -ForegroundColor Green
Write-Host 'Dados de exemplo (opcional):  docker compose exec backend node seed.js   -> admin@saac.demo / admin123'
if ($IA) {
    Write-Host 'Primeira vez com IA em container: powershell -ExecutionPolicy Bypass -File scripts\docker-modelos.ps1'
} else {
    Write-Host 'A IA usa o Ollama do computador (http://localhost:11434). Sem ele, o resto do sistema funciona.'
}
