$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output = Join-Path (Split-Path -Parent $PSScriptRoot) '.local'
[void](New-Item -ItemType Directory -Force -Path $output)
foreach ($name in 'Capture', 'Sources') {
    & $compiler /nologo /langversion:5 /warnaserror+ /optimize+ /platform:x64 /target:exe /reference:System.Web.Extensions.dll "/out:$output\$name.exe" "$PSScriptRoot\$name.cs"
    if ($LASTEXITCODE -ne 0) { throw "Friday $name build failed." }
}
