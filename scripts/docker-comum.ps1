# Funções compartilhadas pelos scripts docker-*.ps1. Não execute diretamente.

# O docker escreve o progresso em stderr; com 'Stop', o PowerShell 5.1 trataria isso como erro.
$ErrorActionPreference = 'Continue'
$Raiz = Split-Path -Parent $PSScriptRoot
Set-Location $Raiz
$ArquivoEnv = Join-Path $Raiz '.env'

function Stop-ComErro([string]$Mensagem) {
    Write-Host ''
    Write-Host "ERRO: $Mensagem" -ForegroundColor Red
    exit 1
}

function Assert-DockerAberto {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Stop-ComErro 'O comando "docker" não foi encontrado. Instale o Docker Desktop: https://www.docker.com/products/docker-desktop/'
    }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) {
        Stop-ComErro 'O Docker não respondeu. Abra o Docker Desktop, espere aparecer "Engine running" e rode de novo.'
    }
}

function Get-ValorEnv([string]$Nome, [string]$Padrao = '') {
    if (-not (Test-Path $ArquivoEnv)) { return $Padrao }
    $valor = $Padrao
    foreach ($linha in Get-Content $ArquivoEnv) {
        if ($linha -match "^\s*$Nome\s*=(.*)$") { $valor = $Matches[1].Trim().Trim('"', "'") }
    }
    if ($valor -eq '') { return $Padrao }
    return $valor
}

function Assert-ArquivoEnv {
    if (-not (Test-Path $ArquivoEnv)) {
        Stop-ComErro "O arquivo .env não existe em $Raiz.`nCrie com valores gerados:  powershell -ExecutionPolicy Bypass -File scripts\docker-up.ps1 -CriarEnv`nOu copie .env.docker.example para .env e preencha JWT_SECRET e CODIGO_CONVITE."
    }
    if ((Get-ValorEnv 'JWT_SECRET').Length -lt 32) {
        Stop-ComErro 'JWT_SECRET está vazio ou tem menos de 32 caracteres no .env. Para gerar um:  docker run --rm node:22-bookworm-slim node -e "console.log(require(''crypto'').randomBytes(32).toString(''hex''))"'
    }
    if ((Get-ValorEnv 'CODIGO_CONVITE') -eq '') {
        Stop-ComErro 'CODIGO_CONVITE está vazio no .env. Escolha um código para o cadastro de novos usuários.'
    }
}

function Get-ArgumentosEnv([switch]$IA, [switch]$Demo) {
    $a = @('--env-file', '.env')
    if ($IA) { $a += @('--env-file', 'docker/ia.env') }
    if ($Demo) { $a += @('--env-file', 'docker/demo.env') }
    return $a
}

function Get-UrlSaac {
    return "http://localhost:$(Get-ValorEnv 'SAAC_PORTA' '8080')"
}
