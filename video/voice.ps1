# A computer voice for the draft only: it shows the timing. Works offline. The narrator's own voice replaces it.
param([string]$Out)
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice.SelectVoice('Microsoft Zira Desktop'); $voice.Rate = 0
$lines = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'narration.json') | ConvertFrom-Json
foreach ($line in $lines) {
  $voice.SetOutputToWaveFile((Join-Path $Out "$($line.shot).wav"))
  $voice.Speak(($line.say -replace ([string][char]0x20B9 + '(\d+)'), '$1 rupees'))
}
$voice.Dispose()
