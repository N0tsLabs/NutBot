$ErrorActionPreference = 'Stop'

# Print the Windows default capture endpoint id (eCapture + eConsole), e.g.
# {0.0.1.00000000}.{54a78347-4229-4ec2-802a-39a32bbb652c}
# The sherpa listener turns this GUID into an ffmpeg dshow alternative name,
# so changing the default microphone in Windows is picked up automatically.
# Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less UTF-8 as
# the ANSI code page, and some Chinese punctuation can swallow line breaks.
$source = Join-Path $PSScriptRoot 'default-input.cs'
Add-Type -Path $source

[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[N0tsDefaultCapture]::Get()
