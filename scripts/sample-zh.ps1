# Windows PowerShell: synthesize a test fixture without opening a speaker or microphone.
param([string]$OutputName='test-zh.pcm')
$ErrorActionPreference = 'Stop'
if ($OutputName -notmatch '^[a-z0-9-]+\.pcm$') { throw 'Expected a simple PCM filename.' }
Add-Type -AssemblyName System.Speech
$folder = Join-Path $PSScriptRoot '../.local'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$path = Join-Path $folder $OutputName
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$buffer = New-Object IO.MemoryStream
try {
    $voice.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::NotSet, [System.Speech.Synthesis.VoiceAge]::NotSet, 0, [cultureinfo]'zh-CN')
    if ($voice.Voice.Culture.Name -ne 'zh-CN') { throw 'Install an offline zh-CN voice first.' }
    $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,16,1)
    $voice.SetOutputToAudioStream($buffer,$format)
    # UTF-8 source, including on Windows PowerShell 5.1 without a BOM.
    $sentence = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('5aSn5a625aW977yM5LuK5aSp5oiR5Lus6K6o6K666aG555uu6K6h5YiS77yM5Lya6K6u5a6J5o6S5Zyo5pif5pyf5LqM44CC'))
    $voice.Speak($sentence)
    if ($OutputName -eq 'trial-zh.pcm') {
        foreach ($line in '6LCB6LSf6LSj6Iqv54mH6aqM6K+B77yf','6Iqv54mH6aqM6K+B55Sx5rWL6K+V5bCP57uE6LSf6LSj44CC') {
            $buffer.Write((New-Object byte[] 48000),0,48000)
            $voice.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)))
        }
    }
    $file = [IO.File]::Open($path,[IO.FileMode]::CreateNew)
    try { $buffer.WriteTo($file) } finally { $file.Dispose() }
} finally { $voice.Dispose(); $buffer.Dispose() }
