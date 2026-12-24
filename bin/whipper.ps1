# The Windows version of the whipper script next to it. Start it through whipper.cmd.

$port = if ($env:CLAUDE_WHIPPER_PORT) { $env:CLAUDE_WHIPPER_PORT } else { 4789 }

function Show-Usage {
  @'
Usage:
  whipper run [--name NAME] COMMAND [ARGUMENTS...]
      Runs a command as usual, and shows a bot that works until it ends.
  whipper say STATE [LABEL] [--name NAME]
      Reports one state: idle, working, done, error or whip.
  whipper help

The overlay hears about the name of the command, the folder and how it ended, never about the
arguments. If it is not running, nothing else changes. CLAUDE_WHIPPER_PORT sets another port.
'@
}

$folder = if ($PWD.Path -eq $HOME) { '~' } else { Split-Path -Leaf $PWD.Path }

function Get-Report([string]$state, [string]$label, [bool]$end) {
  $report = @{ state = $state; label = $label; name = $script:name; project = $folder; session = "$PID"; end = $end }
  ConvertTo-Json -Compress $report
}

$send = {
  param($port, $body)
  try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($body)
    Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/event" -Body $bytes -TimeoutSec 1 | Out-Null
  } catch {}
}

function Send-Report([string]$state, [string]$label, [bool]$end) {
  & $send $port (Get-Report $state $label $end)
}

$name = ''
$rest = @($args)
$verb = if ($rest.Count -gt 0) { $rest[0] } else { 'help' }
$rest = @($rest | Select-Object -Skip 1)

if ($verb -eq 'run') {
  if ($rest.Count -gt 1 -and $rest[0] -eq '--name') {
    $name = $rest[1]
    $rest = @($rest | Select-Object -Skip 2)
  }
  if ($rest.Count -gt 0 -and $rest[0] -eq '--') { $rest = @($rest | Select-Object -Skip 1) }
  if ($rest.Count -eq 0) { Show-Usage; exit 2 }
  $command = $rest[0]
  $rest = @($rest | Select-Object -Skip 1)
  if (-not $name) { $name = [IO.Path]::GetFileNameWithoutExtension($command) }

  Send-Report 'working' 'Running...' $false
  # A long command says now and then that it is still there.
  $beat = [PowerShell]::Create()
  [void]$beat.AddScript("param(`$port, `$body) `$send = { $send }; while (`$true) { Start-Sleep 120; & `$send `$port `$body }")
  [void]$beat.AddArgument($port).AddArgument((Get-Report 'working' 'Running...' $false))
  [void]$beat.BeginInvoke()

  # Stays like this when you press Ctrl+C.
  $code = 130
  try {
    $global:LASTEXITCODE = 0
    & $command @rest
    $code = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } else { 0 }
  } catch [System.Management.Automation.CommandNotFoundException] {
    [Console]::Error.WriteLine("whipper: $command was not found")
    $code = 127
  } catch {
    [Console]::Error.WriteLine($_)
    $code = 1
  } finally {
    $beat.Stop()
    if ($code -eq 0) { Send-Report 'done' '' $true }
    elseif ($code -eq 130) { Send-Report 'idle' '' $true }
    else { Send-Report 'error' "Exit code $code" $true }
  }
  exit $code
}

if ($verb -eq 'say') {
  $state = if ($rest.Count -gt 0) { $rest[0] } else { '' }
  $rest = @($rest | Select-Object -Skip 1)
  $label = ''
  if ($rest.Count -gt 0 -and $rest[0] -ne '--name') {
    $label = $rest[0]
    $rest = @($rest | Select-Object -Skip 1)
  }
  if ($rest.Count -gt 1 -and $rest[0] -eq '--name') { $name = $rest[1] }
  if ($state -notin 'idle', 'working', 'done', 'error', 'whip') { Show-Usage; exit 2 }
  if (-not $name) { $name = 'script' }
  & $send $port (ConvertTo-Json -Compress @{ state = $state; label = $label; name = $name; project = $folder })
  exit 0
}

Show-Usage
if ($verb -notin 'help', '-h', '--help') { exit 2 }
