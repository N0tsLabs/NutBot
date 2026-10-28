$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech

$culture = if ($args.Count -gt 0) { $args[0] } else { 'zh-CN' }
$engine = $null
foreach ($info in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()) {
  if ($info.Culture.Name -eq $culture) {
    $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine $info
    break
  }
}
if (-not $engine) {
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine
}

# 唤醒词用受限语法，准确率远高于自由听写。
$choices = New-Object System.Speech.Recognition.Choices
$choices.Add('坚果')
$choices.Add('坚果坚果')
$choices.Add('你好坚果')
$builder = New-Object System.Speech.Recognition.GrammarBuilder
$builder.Append($choices)
$wakeGrammar = New-Object System.Speech.Recognition.Grammar($builder)
$wakeGrammar.Name = 'wake'

$dictation = New-Object System.Speech.Recognition.DictationGrammar
$dictation.Name = 'dictation'

$engine.LoadGrammar($wakeGrammar)
$engine.LoadGrammar($dictation)
$engine.set_InputToDefaultAudioDevice()

$handler = {
  param($sender, $eventArgs)
  if (-not $eventArgs.Result) { return }
  $payload = @{
    type = 'text'
    grammar = $eventArgs.Result.Grammar.Name
    text = $eventArgs.Result.Text
    confidence = [math]::Round($eventArgs.Result.Confidence, 3)
  }
  [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}
$engine.add_SpeechRecognized($handler)

$engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple) | Out-Null
[Console]::Out.WriteLine('{"type":"ready"}')
[Console]::Out.Flush()

while ($true) {
  Start-Sleep -Milliseconds 200
}
