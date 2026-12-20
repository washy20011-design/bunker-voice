param(
  [string]$Notes = "Обновление Bunker Voice"
)

$ErrorActionPreference = "Stop"
$repo = "washy20011-design/bunker-voice"
$pkg = Get-Content -Path "$PSScriptRoot\package.json" -Raw | ConvertFrom-Json
$ver = $pkg.version
$tag = "v$ver"
$setupPath = Join-Path $PSScriptRoot "release\Bunker Voice $ver Setup.exe"

if (-not (Test-Path $setupPath)) {
  Write-Host "Building Bunker Voice $ver..."
  npm run dist
}

if (-not (Test-Path $setupPath)) {
  throw "Setup executable not found: $setupPath"
}

$assetName = "Bunker-Voice-$ver-Setup.exe"
$stagingDir = Join-Path $PSScriptRoot "release\gh-publish"
if (Test-Path $stagingDir) { Remove-Item $stagingDir -Recurse -Force }
New-Item -ItemType Directory -Path $stagingDir | Out-Null

$stagedExe = Join-Path $stagingDir $assetName
Copy-Item -Path $setupPath -Destination $stagedExe -Force

$downloadUrl = "https://github.com/$repo/releases/download/$tag/$assetName"
$manifest = @{
  version = $ver
  url     = $downloadUrl
  notes   = $Notes
} | ConvertTo-Json

$manifestPath = Join-Path $stagingDir "latest.json"
[System.IO.File]::WriteAllText($manifestPath, $manifest, [System.Text.Encoding]::UTF8)

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw "GitHub CLI (gh) not installed. Install with: winget install GitHub.cli && gh auth login"
}

Write-Host "Publishing $tag to GitHub Releases ($repo)..."
gh release create $tag $stagedExe $manifestPath --repo $repo --title "Bunker Voice $ver" --notes $Notes --latest
if ($LASTEXITCODE -ne 0) {
  throw "gh release create failed (exit code $LASTEXITCODE)"
}
Write-Host "Done! Public download: $downloadUrl"
