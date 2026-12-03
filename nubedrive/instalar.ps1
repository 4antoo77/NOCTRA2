# Instalador de NubeDrive para Windows (PowerShell). Ejecutar desde la carpeta nubedrive:
#   powershell -ExecutionPolicy Bypass -File .\instalar.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Host 'Docker no esta instalado. Instala Docker Desktop: https://www.docker.com/products/docker-desktop/ y vuelve a ejecutar.' -ForegroundColor Red
    exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Docker esta instalado pero apagado. Abre Docker Desktop, espera a que diga "Running" y vuelve a ejecutar.' -ForegroundColor Red
    exit 1
}

function New-Secret([int]$bytes = 32) {
    $b = New-Object byte[] $bytes
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    return ([Convert]::ToBase64String($b)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

if (-not (Test-Path .env)) {
    Write-Host ''
    Write-Host 'Voy a crear el archivo .env (configuracion privada). Pega lo que te pida; Enter para saltar lo opcional.'
    $apiKey = New-Secret 24
    $secret = New-Secret 32
    $url = Read-Host 'Direccion publica del motor [https://nubedrive.antooserver.win]'
    if (-not $url) { $url = 'https://nubedrive.antooserver.win' }
    $gid = Read-Host 'GOOGLE_CLIENT_ID (termina en .apps.googleusercontent.com)'
    $gsec = Read-Host 'GOOGLE_CLIENT_SECRET'
    $tok = Read-Host 'TUNNEL_TOKEN de Cloudflare (opcional, para tener HTTPS)'
    $origin = Read-Host 'Pagina que usara el motor [https://antooserver.win]'
    if (-not $origin) { $origin = 'https://antooserver.win' }
    $lines = @(
        "NUBEDRIVE_API_KEY=$apiKey",
        "NUBEDRIVE_SECRET=$secret",
        "PUBLIC_URL=$($url.TrimEnd('/'))",
        "GOOGLE_CLIENT_ID=$gid",
        "GOOGLE_CLIENT_SECRET=$gsec",
        "NUBEDRIVE_ALLOWED_ORIGINS=$($origin.TrimEnd('/'))"
    )
    if ($tok) { $lines += "TUNNEL_TOKEN=$tok"; $lines += 'COMPOSE_PROFILES=tunnel' }
    [IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), (($lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))
    Write-Host '.env creado.' -ForegroundColor Green
} else {
    Write-Host '.env ya existe; se conserva.'
}

docker compose up -d --build
if ($LASTEXITCODE -ne 0) { Write-Host 'Fallo al arrancar. Copia el mensaje de arriba y envialo.' -ForegroundColor Red; exit 1 }

$key = ((Get-Content .env) | Where-Object { $_ -like 'NUBEDRIVE_API_KEY=*' }) -replace '^NUBEDRIVE_API_KEY=', ''
$pub = ((Get-Content .env) | Where-Object { $_ -like 'PUBLIC_URL=*' }) -replace '^PUBLIC_URL=', ''
Write-Host ''
Write-Host 'LISTO. NubeDrive esta corriendo.' -ForegroundColor Green
Write-Host "  Local:          http://localhost:8080"
Write-Host "  Publico:        $pub   (cuando el tunel este configurado)"
Write-Host "  Clave de acceso (guardala): $key" -ForegroundColor Yellow
Write-Host ''
Write-Host 'Ver registro:   docker compose logs -f'
Write-Host 'Detener:        docker compose down'
