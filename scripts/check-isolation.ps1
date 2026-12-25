# Windows PowerShell 5.1, offline zh-CN desktop voice, Node 24.2+.
# Prepare the native helper and offline model per docs/audio.md first.
# From the repository root: powershell.exe -NoProfile -File scripts/check-isolation.ps1 -AllowTestPlayback
[CmdletBinding()]
param([switch]$AllowTestPlayback, [ValidateSet('target','control')][string]$Player)
$ErrorActionPreference = 'Stop'
if (-not $AllowTestPlayback) {
    throw 'No playback or capture started. Pass -AllowTestPlayback to hear two synthetic sentences and test both disposable processes locally.'
}
if (-not $Player) {
    & node (Join-Path $PSScriptRoot 'check-isolation.ts') --allow-test-playback
    exit $LASTEXITCODE
}

# Child protocol: prepare in memory, announce this exact process, play once on
# command, and stay alive until the loopback readers have drained and stopped.
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$wav = New-Object IO.MemoryStream
$sound = New-Object System.Media.SoundPlayer
try {
    $voice.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [cultureinfo]'zh-CN')
    if ($voice.Voice.Culture.Name -ne 'zh-CN') { throw 'Install an offline zh-CN voice first.' }
    # UTF-8 encoded literals keep this file ASCII for Windows PowerShell 5.1.
    $phrase = if ($Player -eq 'target') { '5aSn5a625aW977yM5LuK5aSp5oiR5Lus6K6o6K666aG555uu6K6h5YiS44CC' }
              else { '5piO5aSp5LiK5Y2I5Y675YWs5Zut5pWj5q2l77yM5aSp5rCU6Z2e5bi45aW944CC' }
    $voice.SetOutputToWaveStream($wav)
    $voice.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($phrase)))
    $voice.SetOutputToNull()
    $wav.Position = 0
    $sound.Stream = $wav
    $sound.Load()
    [Console]::WriteLine((Get-Process -Id $PID).StartTime.ToFileTimeUtc())
    if ([Console]::ReadLine() -eq 'play') {
        $sound.PlaySync()
        [Console]::WriteLine('done')
        [void][Console]::ReadLine()
    }
} finally { $sound.Dispose(); $wav.Dispose(); $voice.Dispose() }
