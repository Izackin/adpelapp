# Run as the same Windows account that provisioned the DPAPI secrets.
# Secret payload is a PSCredential per name, stored by Export-Clixml.
param(
  [Parameter(Mandatory=$true)][string]$ConfigDirectory,
  [ValidateSet('Poll','FirstBackup','Verify')][string]$Mode='Poll'
)
$ErrorActionPreference='Stop'
try {
  $dir=(Resolve-Path -LiteralPath $ConfigDirectory).Path
  $config=Get-Content -LiteralPath (Join-Path $dir 'settings.json') -Raw | ConvertFrom-Json
  $allowed=@('AMENFY_BACKUP_ENABLED','AMENFY_ENCRYPTED_STAGING','AMENFY_STAGING_CONFIRMED_ENCRYPTED',
    'AMENFY_MAX_SOURCE_BYTES','AMENFY_AUTOMATIC_BACKUP','RESTIC_REPOSITORY','RESTIC_PASSWORD_FILE',
    'PGHOST','PGUSER','PGPORT','PGDATABASE','PGSSLMODE','PGSSLROOTCERT','AMENFY_PUBLISHABLE_KEY')
  foreach ($property in $config.PSObject.Properties) {
    if ($property.Name -notin $allowed) { throw 'Invalid configuration field' }
    [Environment]::SetEnvironmentVariable($property.Name,[string]$property.Value,'Process')
  }
  foreach ($name in @('PGPASSWORD','AMENFY_STORAGE_SECRET','AMENFY_WORKER_TOKEN')) {
    if ($name -eq 'AMENFY_WORKER_TOKEN' -and $Mode -ne 'Poll') { continue }
    $credential=Import-Clixml -LiteralPath (Join-Path $dir "$name.xml")
    if ($credential -isnot [System.Management.Automation.PSCredential]) { throw 'Invalid credential' }
    [Environment]::SetEnvironmentVariable($name,$credential.GetNetworkCredential().Password,'Process')
  }
  $switch=@{'Poll'='--poll';'FirstBackup'='--once-local';'Verify'='--verify-local'}[$Mode]
  & python (Join-Path $PSScriptRoot 'agent.py') $switch
  exit $LASTEXITCODE
} catch {
  Write-Output '{"state":"failed","error_code":"configuration"}'
  exit 1
} finally {
  foreach ($name in @('PGPASSWORD','AMENFY_STORAGE_SECRET','AMENFY_WORKER_TOKEN')) {
    [Environment]::SetEnvironmentVariable($name,$null,'Process')
  }
}
