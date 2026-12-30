$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root '.local/TimelineTest.exe'
[void](New-Item -ItemType Directory -Force -Path (Split-Path -Parent $out))
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
& $compiler /nologo /langversion:5 /warnaserror+ /platform:x64 /main:TimelineTest "/out:$out" "$root\native\Capture.cs" "$root\test\Timeline.cs"
if ($LASTEXITCODE) { throw 'Synthetic timeline build failed' }
& $out
if ($LASTEXITCODE) { throw 'Synthetic timeline test failed' }
