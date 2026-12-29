# Prints the path of a Node.js that can run chomiii. Fetches one from nodejs.org when there is none.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Test-Node($path) {
    try { return [version]((& $path --version).TrimStart('v')) -ge [version]'22.18.0' } catch { return $false }
}

$found = Get-Command node -ErrorAction SilentlyContinue
if ($found -and (Test-Node $found.Source)) { Write-Output $found.Source; exit 0 }

$data = if ($env:CHOMIII_DATA_DIR) { $env:CHOMIII_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'chomiii' }
$tools = Join-Path $data 'tools'
$node = Join-Path $tools 'node\node.exe'
if ((Test-Path $node) -and (Test-Node $node)) { Write-Output $node; exit 0 }

[Console]::Error.WriteLine('Getting Node.js, which chomiii runs on. This happens once.')
$kind = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'win-arm64.zip' } else { 'win-x64.zip' }
$from = 'https://nodejs.org/dist/latest-v22.x'
$line = (Invoke-WebRequest -UseBasicParsing "$from/SHASUMS256.txt").Content -split "`n" | Where-Object { $_ -match "-$([regex]::Escape($kind))\s*$" } | Select-Object -First 1
$sum, $name = $line.Trim() -split '\s+'
New-Item -ItemType Directory -Force $tools | Out-Null
$zip = Join-Path $tools $name
Invoke-WebRequest -UseBasicParsing "$from/$name" -OutFile $zip
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sum) { Remove-Item $zip; throw 'The Node.js download was damaged. Start chomiii again.' }
Expand-Archive $zip $tools -Force
Remove-Item $zip
$old = Join-Path $tools 'node'
if (Test-Path $old) { Remove-Item $old -Recurse -Force }
Rename-Item (Join-Path $tools ($name -replace '\.zip$', '')) 'node'
Write-Output $node
