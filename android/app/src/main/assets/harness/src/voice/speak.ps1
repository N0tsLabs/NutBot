param(
  [Parameter(Mandatory = $true)][string]$TextFile,
  [string]$Voice = 'Microsoft Huihui Desktop'
)

Add-Type -AssemblyName System.Speech
$text = Get-Content -Raw -Encoding UTF8 $TextFile
if (-not $text -or -not $text.Trim()) { exit 0 }

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $synth.SelectVoice($Voice) } catch { }
$synth.Rate = 0
$synth.Volume = 100
$synth.Speak($text)
$synth.Dispose()
