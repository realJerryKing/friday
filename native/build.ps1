$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output = Join-Path (Split-Path -Parent $PSScriptRoot) '.local'
[void](New-Item -ItemType Directory -Force -Path $output)
& $compiler /nologo /langversion:5 /warnaserror+ /optimize+ /platform:x64 /target:exe "/out:$output\Capture.exe" "$PSScriptRoot\Capture.cs"
if ($LASTEXITCODE -ne 0) { throw 'Friday capture build failed.' }
