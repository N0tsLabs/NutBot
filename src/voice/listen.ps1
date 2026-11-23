$ErrorActionPreference = 'Stop'

# Node 按 UTF-8 读取 stdout；Windows PowerShell 默认用控制台代码页（中文系统是 936），
# 不显式设置的话识别结果里的中文会变成乱码，唤醒词和指令都无法匹配。
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding

Add-Type -AssemblyName System.Speech

$culture = if ($args.Count -gt 0 -and $args[0]) { $args[0] } else { 'zh-CN' }
$wakeWord = if ($args.Count -gt 1 -and $args[1]) { $args[1] } else { [string][char]0x575A + [char]0x679C }
$engine = $null
foreach ($info in [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()) {
  if ($info.Culture.Name -eq $culture) {
    $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine $info
    break
  }
}
if (-not $engine) {
  $payload = @{ type = 'error'; message = "no speech recognizer for $culture" }
  [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  exit 2
}

$mode = if ($args.Count -gt 2 -and $args[2]) { $args[2] } else { 'wake' }

# Push-to-talk: one dictation utterance, then exit. No wake grammar.
if ($mode -eq 'ptt') {
  $dictation = New-Object System.Speech.Recognition.DictationGrammar
  $dictation.Name = 'ptt'
  $engine.LoadGrammar($dictation)
  $engine.SetInputToDefaultAudioDevice()
  $global:pttDone = $false
  $handler = {
    param($sender, $eventArgs)
    if (-not $eventArgs.Result) { return }
    $payload = @{
      type = 'text'
      grammar = 'ptt'
      text = $eventArgs.Result.Text
      confidence = [math]::Round($eventArgs.Result.Confidence, 3)
    }
    [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
    $global:pttDone = $true
  }
  $engine.add_SpeechRecognized($handler)
  $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Single) | Out-Null
  [Console]::Out.WriteLine('{"type":"ready"}')
  [Console]::Out.Flush()
  $deadline = (Get-Date).AddSeconds(25)
  while (-not $global:pttDone -and (Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 100
  }
  if (-not $global:pttDone) {
    $payload = @{ type = 'error'; message = 'ptt timeout' }
    [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
  exit 0
}

# Wake word supports comma/semicolon separated aliases.
$words = @($wakeWord -split '[,;]') | ForEach-Object { $_.Trim() } | Where-Object { $_ }
if (-not $words -or $words.Count -eq 0) {
  $words = @([string][char]0x575A + [char]0x679C)
}

# Wake word uses a constrained grammar for much better accuracy than dictation.
$choices = New-Object System.Speech.Recognition.Choices
foreach ($word in $words) {
  $choices.Add($word)
  $choices.Add("$word$word")
}
$builder = New-Object System.Speech.Recognition.GrammarBuilder
$builder.Culture = $engine.RecognizerInfo.Culture
$builder.Append($choices)
$wakeGrammar = New-Object System.Speech.Recognition.Grammar($builder)
$wakeGrammar.Name = 'wake'

$dictation = New-Object System.Speech.Recognition.DictationGrammar
$dictation.Name = 'dictation'

$engine.LoadGrammar($wakeGrammar)
$engine.LoadGrammar($dictation)
$engine.SetInputToDefaultAudioDevice()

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
