# Baixa o modelo de texto e o de embeddings no Ollama em container e confere /api/ia/status.
# O status exige login; o padrão é o admin do seed. Use -Email e -Senha para outro usuário.
param(
    [string]$Email = 'admin@saac.demo',
    [string]$Senha = 'admin123'
)

. (Join-Path $PSScriptRoot 'docker-comum.ps1')

Assert-DockerAberto
Assert-ArquivoEnv

$envs = Get-ArgumentosEnv -IA
docker compose @envs up -d --build --wait
if ($LASTEXITCODE -ne 0) {
    Stop-ComErro "Os containers não ficaram saudáveis. Se o Ollama do computador está aberto, a porta 11434 está ocupada: defina OLLAMA_PORTA=11435 no .env."
}

foreach ($modelo in @((Get-ValorEnv 'OLLAMA_MODEL' 'llama3.1:8b'), 'nomic-embed-text')) {
    Write-Host ''
    Write-Host "Baixando $modelo ..."
    $inicio = Get-Date
    docker compose @envs exec -T ollama ollama pull $modelo
    if ($LASTEXITCODE -ne 0) { Stop-ComErro "Falha ao baixar $modelo. Confira a internet e o espaço em disco." }
    Write-Host ("$modelo pronto em {0:N0} s" -f ((Get-Date) - $inicio).TotalSeconds)
}

# Achados cadastrados antes de o modelo existir (o seed, por exemplo) ainda não têm embedding.
Write-Host ''
docker compose @envs exec -T backend node embeddings.js
if ($LASTEXITCODE -ne 0) { Write-Host 'Aviso: não foi possível gerar os embeddings dos achados existentes.' -ForegroundColor Yellow }

$url = Get-UrlSaac
$corpo = @{ email = $Email; senha = $Senha } | ConvertTo-Json
try {
    $login = Invoke-RestMethod -Method Post -Uri "$url/api/auth/login" -ContentType 'application/json' -Body $corpo
} catch {
    Write-Host ''
    Write-Host "Modelos baixados, mas o login de $Email falhou e /api/ia/status não foi conferido." -ForegroundColor Yellow
    Write-Host 'Crie o usuário de exemplo com  docker compose exec backend node seed.js  ou informe -Email e -Senha.'
    exit 2
}

try {
    $status = Invoke-RestMethod -Uri "$url/api/ia/status" -Headers @{ Authorization = "Bearer $($login.token)" }
} catch {
    Stop-ComErro "Não foi possível consultar $url/api/ia/status: $($_.Exception.Message)"
}
Write-Host ''
Write-Host '/api/ia/status:'
$status | ConvertTo-Json -Depth 4
if (-not $status.disponivel) { Stop-ComErro 'O backend respondeu, mas a IA não está disponível (veja a mensagem acima).' }
Write-Host 'IA disponível.' -ForegroundColor Green
