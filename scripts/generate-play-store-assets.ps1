# Generates Google Play listing images (Windows, from repo root):
#   .\scripts\generate-play-store-assets.ps1
# Outputs:
#   assets/play-store-listing/store-icon-512.png
#
# The feature graphic and screenshots are made by marketing/ (see marketing/README.md).

$ErrorActionPreference = "Stop"
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repoRoot

$outDir = Join-Path $repoRoot "assets\play-store-listing"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Add-Type -AssemblyName System.Drawing

# --- 1) Store icon 512×512 ---
$iconSrcPath = Join-Path $repoRoot "assets\icon.png"
if (-not (Test-Path $iconSrcPath)) { throw "Missing assets\icon.png" }
$srcIcon = [System.Drawing.Image]::FromFile($iconSrcPath)
try {
  $out512 = New-Object System.Drawing.Bitmap 512, 512
  $g = [System.Drawing.Graphics]::FromImage($out512)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  # Use the inner rounded tile, full bleed: Play applies its own rounded mask, so the outer
  # border of assets/icon.png would otherwise show as a frame inside a frame.
  $tile = New-Object System.Drawing.Rectangle 118, 122, 788, 788
  $g.DrawImage($srcIcon, (New-Object System.Drawing.Rectangle 0, 0, 512, 512), $tile, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $iconOut = Join-Path $outDir "store-icon-512.png"
  $out512.Save($iconOut, [System.Drawing.Imaging.ImageFormat]::Png)
  $out512.Dispose()
  Write-Host "Wrote $iconOut ($([math]::Round((Get-Item $iconOut).Length / 1KB, 1)) KB)"
} finally {
  $srcIcon.Dispose()
}

Write-Host "Upload it in Play Console > Main store listing."
