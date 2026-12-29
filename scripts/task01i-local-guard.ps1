param(
  [string]$EnvFile = (Join-Path $PSScriptRoot '..\backend\.env.dev3-test'),
  [string]$ApiBase = 'http://127.0.0.1:5000/api/v1'
)

$ErrorActionPreference = 'Stop'
$expectedDb = 'legalpro_dev3_test'
$expectedApi = 'http://127.0.0.1:5000/api/v1'

if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) { throw 'FAIL-CLOSED: local test environment file is missing.' }
if ($ApiBase.TrimEnd('/') -ne $expectedApi) { throw 'FAIL-CLOSED: API base is not the approved local loopback backend.' }

$envValues = @{}
foreach ($line in Get-Content -LiteralPath $EnvFile) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$' -and $matches[1] -notmatch '^#') {
    $value = $matches[2].Trim().Trim('"').Trim("'")
    $envValues[$matches[1]] = $value
  }
}

if ($envValues['DB_HOST'] -ne '127.0.0.1') { throw 'FAIL-CLOSED: DB_HOST must be 127.0.0.1.' }
if ($envValues['DB_PORT'] -ne '3306') { throw 'FAIL-CLOSED: DB_PORT must be local XAMPP port 3306.' }
if ($envValues['DB_NAME'] -ne $expectedDb) { throw 'FAIL-CLOSED: DB_NAME is not legalpro_dev3_test.' }
$dbUri = $null
try { $dbUri = [Uri]$envValues['DATABASE_URL'] } catch { throw 'FAIL-CLOSED: DATABASE_URL is missing or invalid.' }
if (-not $dbUri -or $dbUri.Host -ne '127.0.0.1') { throw 'FAIL-CLOSED: DATABASE_URL must resolve to 127.0.0.1.' }
if ($dbUri.Port -ne 3306) { throw 'FAIL-CLOSED: DATABASE_URL must use local MySQL port 3306.' }
if ($dbUri.AbsolutePath.Trim('/') -ne $expectedDb) { throw 'FAIL-CLOSED: DATABASE_URL database path is not legalpro_dev3_test.' }
if ($envValues['NODE_ENV'] -eq 'production' -or $envValues['APP_ENVIRONMENT'] -eq 'production') { throw 'FAIL-CLOSED: production environment marker detected.' }
if (($envValues.Values -join ' ') -match '(?i)railway\.(app|internal)|railway\.com') { throw 'FAIL-CLOSED: Railway reference detected in local test configuration.' }

# A test environment must not enable outbound integrations or production automation.
foreach ($name in @('INTEGRATION_AUTO_SYNC','WORKFLOW_ESCALATIONS')) {
  if ($envValues.ContainsKey($name) -and $envValues[$name] -notmatch '^(?i:false|0|off|disabled)$') {
    throw "FAIL-CLOSED: $name is not explicitly disabled."
  }
}
# These two features are documented as disabled unless explicitly configured with a
# non-empty trigger/channel list; an empty value is therefore a closed state.
foreach ($name in @('DOCUMENT_DATE_TRIGGERS','DEADLINE_ALERTS')) {
  if ($envValues[$name] -and $envValues[$name].Trim() -and $envValues[$name] -notmatch '^(?i:false|0|off|disabled)$') {
    throw "FAIL-CLOSED: $name must be empty or explicitly disabled in the local test environment."
  }
}
if ($envValues['SMTP_HOST'] -and $envValues['SMTP_HOST'] -notmatch '^(?i:localhost|127\.0\.0\.1|disabled|none)$') {
  throw 'FAIL-CLOSED: SMTP host is not local/disabled.'
}
foreach ($name in @('AZURE_MAILBOX_EMAIL','M365_WEBHOOK_SECRET','TIMING_API_TOKEN','TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','S3_ENDPOINT','S3_BUCKET_NAME','S3_ACCESS_KEY','S3_SECRET_KEY','REDIS_URL','PUBLIC_BACKEND_URL','RESTORE_TEST_DATABASE_URL')) {
  if ($envValues[$name] -and $envValues[$name].Trim()) { throw "FAIL-CLOSED: $name must be empty in this document-only local test environment." }
}

[pscustomobject]@{
  Guard = 'PASS'
  ApiBase = $expectedApi
  DatabaseHost = '127.0.0.1'
  DatabaseName = $expectedDb
  PrismaDatabaseHost = $dbUri.Host
  PrismaDatabaseName = $dbUri.AbsolutePath.Trim('/')
  RailwayReference = $false
  ProductionMode = $false
  ExternalJobsDisabled = $true
} | ConvertTo-Json -Compress
