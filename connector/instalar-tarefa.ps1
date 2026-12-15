# Agenda o conector para rodar a cada 5 minutos no Agendador de Tarefas do Windows.
# Execute no PowerShell como administrador, dentro da pasta do conector:
#   powershell -ExecutionPolicy Bypass -File .\instalar-tarefa.ps1
# Usa o node\node.exe da própria pasta, se existir; senão, o Node instalado no Windows.
param(
  [int]$IntervaloMinutos = 5,
  [string]$Node
)
$ErrorActionPreference = "Stop"
$pasta = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Node) {
  $local = Join-Path $pasta "node\node.exe"
  if (Test-Path $local) { $Node = $local } else { $Node = (Get-Command node -ErrorAction SilentlyContinue).Source }
}
if (-not $Node) { throw "Node.js não encontrado. Instale o Node 20 ou superior ou informe -Node C:\caminho\node.exe" }
if (-not (Test-Path (Join-Path $pasta "config.json"))) { throw "Crie o config.json antes de agendar." }

$acao = New-ScheduledTaskAction -Execute $Node -Argument "`"$pasta\conector.mjs`" sincronizar" -WorkingDirectory $pasta
$gatilho = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes $IntervaloMinutos)
$config = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName "IRTECH Atendimento - Conector de requisicoes" -Action $acao -Trigger $gatilho `
  -Settings $config -User "SYSTEM" -RunLevel Highest -Force | Out-Null
Write-Host "Tarefa agendada a cada $IntervaloMinutos minutos usando $Node. Acompanhe em $pasta\conector.log"
