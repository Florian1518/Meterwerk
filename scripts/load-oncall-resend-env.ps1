param(
  [string]$Path = 'C:\Users\jmous\.meterwerk-secrets\oncall-resend.env'
)
$ErrorActionPreference = 'Stop'
$required = @(
  'ONCALL_EMAIL_PROVIDER',
  'ONCALL_RESEND_API_KEY',
  'ONCALL_EMAIL_FROM',
  'ONCALL_EMAIL_PRIMARY',
  'ONCALL_EMAIL_BACKUP',
  'ONCALL_EMAIL_SEND'
)
if (-not [IO.Path]::IsPathRooted($Path) -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) {
  throw 'Resend environment file unavailable.'
}
$values = @{}
foreach ($line in [IO.File]::ReadAllLines($Path)) {
  if ($line -match '^\s*(?:#|$)') { continue }
  if ($line -notmatch '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
    throw 'Resend environment file format invalid.'
  }
  $name = $Matches[1]
  if ($name -notin $required) { continue }
  if ($values.ContainsKey($name)) { throw 'Duplicate Resend environment key.' }
  $value = $Matches[2]
  if ($value.Length -ge 2 -and (($value[0] -eq '"' -and $value[-1] -eq '"') -or ($value[0] -eq "'" -and $value[-1] -eq "'"))) {
    $value = $value.Substring(1, $value.Length - 2)
  }
  $values[$name] = $value
}
foreach ($name in $required) {
  if (-not $values.ContainsKey($name) -or [string]::IsNullOrWhiteSpace($values[$name])) {
    throw 'Required Resend environment value unavailable.'
  }
}
if ($values['ONCALL_EMAIL_SEND'] -ne 'false') {
  throw 'Resend environment must keep ONCALL_EMAIL_SEND=false.'
}
foreach ($name in $required) {
  Set-Item -Path "Env:$name" -Value $values[$name]
}
'RESEND environment loaded into current PowerShell process; send remains disabled.'
