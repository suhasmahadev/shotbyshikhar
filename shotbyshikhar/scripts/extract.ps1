<#
.SYNOPSIS
  Extract hero frame sequences from a source video into WebP sets (desktop + mobile).

.DESCRIPTION
  Requires ffmpeg on PATH.
    (a) desktop: 1920 wide, webp q80  -> <OutRoot>/<Scene>/desktop
    (b) mobile : 1080 wide, every 2nd frame, webp q75 -> <OutRoot>/<Scene>/mobile
    (c) -Interpolate60: minterpolate=fps=60:mi_mode=mci is applied before (a)/(b)

.PARAMETER InputFile    Source video (mp4/mov/...).
.PARAMETER Scene        Scene name; used as the output sub-folder.
.PARAMETER OutRoot      Output root. Default: frames (relative to the current directory).
.PARAMETER Interpolate60 Motion-interpolate to 60 fps first (slow).

.EXAMPLE
  .\scripts\extract.ps1 -InputFile .\hero.mp4 -Scene hero

.EXAMPLE
  .\scripts\extract.ps1 -InputFile .\hero.mp4 -Scene hero -OutRoot .\frontend\public\frames

.EXAMPLE
  .\scripts\extract.ps1 -InputFile .\hero.mp4 -Scene hero -Interpolate60
#>
param(
  [Parameter(Mandatory = $true)][string]$InputFile,
  [Parameter(Mandatory = $true)][string]$Scene,
  [string]$OutRoot = 'frames',
  [switch]$Interpolate60
)

$ErrorActionPreference = 'Stop'

if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue)) {
  throw 'ffmpeg was not found on PATH. Install it (e.g. winget install Gyan.FFmpeg) and reopen the shell.'
}
if (-not (Test-Path -LiteralPath $InputFile)) { throw "Input file not found: $InputFile" }

$desktopDir = Join-Path $OutRoot "$Scene/desktop"
$mobileDir  = Join-Path $OutRoot "$Scene/mobile"
New-Item -ItemType Directory -Force -Path $desktopDir, $mobileDir | Out-Null

$pre = if ($Interpolate60) { 'minterpolate=fps=60:mi_mode=mci,' } else { '' }

# (a) desktop: 1920 wide, webp q80
$vfDesktop = "${pre}scale=1920:-2"
& ffmpeg -y -i $InputFile -vf $vfDesktop -c:v libwebp -quality 80 (Join-Path $desktopDir 'frame-%04d.webp')
if ($LASTEXITCODE -ne 0) { throw 'ffmpeg failed (desktop set).' }

# (b) mobile: 1080 wide, every 2nd frame, webp q75
$vfMobile = "${pre}select='not(mod(n\,2))',scale=1080:-2"
& ffmpeg -y -i $InputFile -vf $vfMobile -vsync vfr -c:v libwebp -quality 75 (Join-Path $mobileDir 'frame-%04d.webp')
if ($LASTEXITCODE -ne 0) { throw 'ffmpeg failed (mobile set).' }

Write-Host "Done: $desktopDir ($((Get-ChildItem $desktopDir).Count) frames), $mobileDir ($((Get-ChildItem $mobileDir).Count) frames)"
