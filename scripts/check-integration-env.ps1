#requires -Version 5.1
<#
.SYNOPSIS
  Offline preflight for live integration credentials. Never prints secret values.

.DESCRIPTION
  Reads apps/api/.env (or -EnvFile), checks that provider mode flags and required
  credential variable names are present and structurally plausible, and reports
  each integration as READY, MOCK, DISABLED, PENDING, INCOMPLETE or BLOCKED.
  Only variable names and reason codes are printed; values are never echoed.
  No network request is made, so READY means "ready to verify live", not
  "live verified".

.PARAMETER EnvFile
  Path to the env file. Defaults to apps/api/.env in this repository.

.PARAMETER Only
  Comma-separated group names to check: email, telephony, speech, whatsapp,
  meta, storage, crm, razorpay. Defaults to all groups.

.PARAMETER Strict
  Exit non-zero unless every selected group is READY.

.PARAMETER AsJson
  Emit machine-readable JSON (still without values).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\check-integration-env.ps1
  powershell -ExecutionPolicy Bypass -File scripts\check-integration-env.ps1 -Only telephony,speech -Strict
#>
[CmdletBinding()]
param(
  [string]$EnvFile = "",
  [string]$Only = "",
  [switch]$Strict,
  [switch]$AsJson
)

$ErrorActionPreference = "Stop"

if (-not $EnvFile) {
  $EnvFile = Join-Path (Split-Path -Parent $PSScriptRoot) "apps\api\.env"
}
if (-not (Test-Path -LiteralPath $EnvFile)) {
  Write-Error "Env file not found: $EnvFile"
  exit 1
}

$allGroups = @("email", "telephony", "speech", "whatsapp", "meta", "storage", "crm", "razorpay")
$selected = $allGroups
if ($Only.Trim()) {
  $selected = @($Only.Split(",") | ForEach-Object { $_.Trim().ToLowerInvariant() } | Where-Object { $_ })
  $unknown = @($selected | Where-Object { $allGroups -notcontains $_ })
  if ($unknown.Count -gt 0) {
    Write-Error ("Unknown group(s): {0}. Valid groups: {1}" -f ($unknown -join ", "), ($allGroups -join ", "))
    exit 1
  }
}

# ---- Parse env file (values stay in memory; never printed) -----------------
$envValues = @{}
$duplicates = New-Object System.Collections.Generic.List[string]
foreach ($rawLine in Get-Content -LiteralPath $EnvFile) {
  $line = [string]$rawLine
  $trim = $line.Trim()
  if (-not $trim -or $trim.StartsWith("#")) { continue }
  if ($trim.StartsWith("export ")) { $trim = $trim.Substring(7).Trim() }
  $idx = $trim.IndexOf("=")
  if ($idx -lt 1) { continue }
  $key = $trim.Substring(0, $idx).Trim()
  $val = $trim.Substring($idx + 1).Trim()
  if ($val.Length -ge 2 -and (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'")))) {
    $val = $val.Substring(1, $val.Length - 2)
  } else {
    $comment = [regex]::Match($val, '^(.*?)\s+#.*$')
    if ($comment.Success) { $val = $comment.Groups[1].Value.Trim() }
  }
  if ($envValues.ContainsKey($key)) {
    if (-not $duplicates.Contains($key)) { $duplicates.Add($key) }
  }
  $envValues[$key] = $val
}

function Get-EnvValue {
  param([string]$Name)
  if ($envValues.ContainsKey($Name)) { return [string]$envValues[$Name] }
  return ""
}

function Test-Placeholder {
  param([string]$Value)
  if ([string]::IsNullOrWhiteSpace($Value)) { return $false }
  $trimmed = $Value.Trim()
  return [bool]($trimmed -match '^(?i)(replace[-_ ]?with|change[-_ ]?me|your[-_ ]|example\b|placeholder\b|dummy\b|todo\b|local-development-|ci-only-|x{4,}|<.+>)$') -or
    [bool]($trimmed -match '(?i)^<.*>$') -or
    $trimmed -eq "local-development-email-code-secret-change-me" -or
    $trimmed -eq "replace-with-a-random-secret-at-least-32-characters"
}

function Test-Value {
  param([string]$Value, [string]$Kind)
  if ([string]::IsNullOrWhiteSpace($Value)) { return "missing" }
  if (Test-Placeholder $Value) { return "placeholder" }
  $v = $Value.Trim()
  switch ($Kind) {
    "email" { if ($v -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { return "invalid-email" } }
    "gmailpass" { if ($v.Replace(" ", "").Length -lt 12) { return "too-short" } }
    "secret32" { if ($v.Length -lt 32) { return "too-short-min-32" } }
    "url" { if ($v -notmatch '^https?://[^\s]+$') { return "invalid-url" } }
    "httpsurl" { if ($v -notmatch '^https://[^\s]+$') { return "must-be-https-url" } }
    "digits" { if ($v -notmatch '^\d{5,}$') { return "must-be-numeric-id" } }
    "hostname" { if ($v -notmatch '^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' -or $v -match '://') { return "must-be-hostname-no-scheme" } }
    default { }
  }
  return ""
}

function Get-ProblemList {
  param([array]$Specs)
  $problems = New-Object System.Collections.Generic.List[string]
  foreach ($spec in $Specs) {
    $reason = Test-Value (Get-EnvValue $spec.Name) $spec.Kind
    if ($reason) {
      if ($spec.Optional -and $reason -eq "missing") { continue }
      $problems.Add(("{0}={1}" -f $spec.Name, $reason))
    }
  }
  return $problems
}

function Add-Result {
  param(
    [string]$Group,
    [string]$Mode,
    [string]$Status,
    [array]$Problems,
    [string]$Notes = ""
  )
  $detail = if ($Problems -and $Problems.Count -gt 0) { $Problems -join ", " } else { "" }
  [PSCustomObject]@{
    Group = $Group
    Mode = $Mode
    Status = $Status
    "Missing/Invalid (names only)" = $detail
    Notes = $Notes
  }
}

$results = New-Object System.Collections.Generic.List[object]

function Get-Mode {
  param([string]$Name, [string]$Default)
  $value = (Get-EnvValue $Name).Trim().ToLowerInvariant()
  if (-not $value) { return $Default }
  return $value
}

function Test-HasAny {
  param([string[]]$Names)
  foreach ($name in $Names) {
    $value = Get-EnvValue $name
    if (-not [string]::IsNullOrWhiteSpace($value) -and -not (Test-Placeholder $value)) { return $true }
  }
  return $false
}

# ---- email (Gmail transactional + operational notifications) ---------------
if ($selected -contains "email") {
  $gmailSpecs = @(
    @{ Name = "GMAIL_USER"; Kind = "email" },
    @{ Name = "GMAIL_APP_PASSWORD"; Kind = "gmailpass" }
  )
  $gmailAny = Test-HasAny @("GMAIL_USER", "GMAIL_APP_PASSWORD")
  $gmailProblems = @(Get-ProblemList $gmailSpecs)
  if (-not $gmailAny) {
    $results.Add((Add-Result "email" "unconfigured" "PENDING" @() "Set GMAIL_USER + GMAIL_APP_PASSWORD (Google App Password); required for verification codes, password resets and operational notifications."))
  } elseif ($gmailProblems.Count -gt 0) {
    $results.Add((Add-Result "email" "gmail" "INCOMPLETE" $gmailProblems "Gmail credentials are partially set or invalid."))
  } else {
    $secretProblems = @(Get-ProblemList @(@{ Name = "EMAIL_CODE_SECRET"; Kind = "secret32" }))
    if ($secretProblems.Count -gt 0) {
      $results.Add((Add-Result "email" "gmail" "INCOMPLETE" $secretProblems "Set a unique EMAIL_CODE_SECRET of 32+ characters; production refuses the dev default."))
    } else {
      $notify = Get-Mode "EMAIL_NOTIFICATIONS_ENABLED" "true"
      $note = "Transactional email ready to verify. Operational notification emails are "
      if ($notify -eq "false") { $note += "disabled by EMAIL_NOTIFICATIONS_ENABLED=false." } else { $note += "enabled; synthetic .test addresses are always refused." }
      $results.Add((Add-Result "email" "gmail" "READY" @() $note))
    }
  }
}

# ---- telephony (Exotel) ----------------------------------------------------
if ($selected -contains "telephony") {
  $mode = Get-Mode "TELEPHONY_PROVIDER" "mock"
  if ($mode -eq "mock" -or $mode -eq "disabled") {
    $results.Add((Add-Result "telephony" $mode ($(if ($mode -eq "mock") { "MOCK" } else { "DISABLED" })) @() "No real calls are placed until TELEPHONY_PROVIDER=exotel and credentials are verified."))
  } elseif ($mode -ne "exotel") {
    $results.Add((Add-Result "telephony" $mode "INCOMPLETE" @("TELEPHONY_PROVIDER=unsupported-value") "Allowed providers: mock, exotel, disabled."))
  } else {
    $problems = @(Get-ProblemList @(
      @{ Name = "TELEPHONY_API_KEY"; Kind = "any" },
      @{ Name = "TELEPHONY_API_SECRET"; Kind = "any" },
      @{ Name = "TELEPHONY_ACCOUNT_SID"; Kind = "any" },
      @{ Name = "TELEPHONY_SUBDOMAIN"; Kind = "hostname" },
      @{ Name = "TELEPHONY_WEBHOOK_SECRET"; Kind = "any" }
    ))
    if ($problems.Count -gt 0) {
      $results.Add((Add-Result "telephony" "exotel" "INCOMPLETE" $problems "Exotel live mode requires all five values. TELEPHONY_SUBDOMAIN must be a hostname only (no https://)."))
    } else {
      $results.Add((Add-Result "telephony" "exotel" "READY" @() "Credentials structurally complete; live call validation still required. Known gap: terminateCall is not implemented and Exotel From/To/CallerId mapping needs account validation."))
    }
  }
}

# ---- speech AI (Sarvam) ----------------------------------------------------
if ($selected -contains "speech") {
  $mode = Get-Mode "SPEECH_AI_PROVIDER" "mock"
  if ($mode -eq "mock" -or $mode -eq "disabled") {
    $results.Add((Add-Result "speech" $mode ($(if ($mode -eq "mock") { "MOCK" } else { "DISABLED" })) @() "Mock speech does not transcribe or synthesise real audio."))
  } elseif ($mode -ne "sarvam") {
    $results.Add((Add-Result "speech" $mode "INCOMPLETE" @("SPEECH_AI_PROVIDER=unsupported-value") "Allowed providers: mock, sarvam, disabled."))
  } else {
    $baseUrl = Get-EnvValue "SPEECH_AI_BASE_URL"
    $specs = @(@{ Name = "SPEECH_AI_API_KEY"; Kind = "any" })
    if (-not [string]::IsNullOrWhiteSpace($baseUrl)) { $specs += @{ Name = "SPEECH_AI_BASE_URL"; Kind = "url" } }
    $problems = @(Get-ProblemList $specs)
    if ($problems.Count -gt 0) {
      $results.Add((Add-Result "speech" "sarvam" "INCOMPLETE" $problems "SPEECH_AI_API_KEY is required; SPEECH_AI_BASE_URL defaults to https://api.sarvam.ai."))
    } else {
      $results.Add((Add-Result "speech" "sarvam" "READY" @() "STT/TTS credentials structurally complete (saaras:v3 / bulbul:v3). Known gap: analyzeConversation is not implemented and still throws NotImplementedByProviderError."))
    }
  }
}

# ---- WhatsApp Cloud API ----------------------------------------------------
if ($selected -contains "whatsapp") {
  $mode = Get-Mode "WHATSAPP_PROVIDER" "mock"
  if ($mode -eq "mock" -or $mode -eq "disabled") {
    $results.Add((Add-Result "whatsapp" $mode ($(if ($mode -eq "mock") { "MOCK" } else { "DISABLED" })) @() "No messages are delivered until WHATSAPP_PROVIDER=meta_cloud and a test recipient is approved."))
  } elseif ($mode -ne "meta_cloud") {
    $results.Add((Add-Result "whatsapp" $mode "INCOMPLETE" @("WHATSAPP_PROVIDER=unsupported-value") "Allowed providers: mock, meta_cloud, disabled."))
  } else {
    $problems = @(Get-ProblemList @(
      @{ Name = "WHATSAPP_ACCESS_TOKEN"; Kind = "any" },
      @{ Name = "WHATSAPP_PHONE_NUMBER_ID"; Kind = "digits" },
      @{ Name = "WHATSAPP_WEBHOOK_VERIFY_TOKEN"; Kind = "any" }
    ))
    $apiVersion = Get-EnvValue "WHATSAPP_API_VERSION"
    if ($apiVersion -and $apiVersion -notmatch '^v\d+\.\d+$') { $problems += "WHATSAPP_API_VERSION=expected-vN.N" }
    if ($problems.Count -gt 0) {
      $results.Add((Add-Result "whatsapp" "meta_cloud" "INCOMPLETE" $problems "Configure webhook https://<api-host>/v1/webhooks/whatsapp with the same verify token."))
    } else {
      $results.Add((Add-Result "whatsapp" "meta_cloud" "READY" @() "Credentials structurally complete; live send/template approval must be verified with an owner-approved test number."))
    }
  }
}

# ---- Meta Lead Ads ---------------------------------------------------------
if ($selected -contains "meta") {
  $metaAny = Test-HasAny @("META_APP_ID", "META_APP_SECRET", "META_VERIFY_TOKEN", "META_PAGE_ACCESS_TOKEN")
  $problems = @(Get-ProblemList @(
    @{ Name = "META_APP_ID"; Kind = "digits" },
    @{ Name = "META_APP_SECRET"; Kind = "any" },
    @{ Name = "META_VERIFY_TOKEN"; Kind = "any" },
    @{ Name = "META_PAGE_ACCESS_TOKEN"; Kind = "any"; Optional = $true }
  ))
  if (-not $metaAny) {
    $results.Add((Add-Result "meta" "unconfigured" "PENDING" @() "Webhook GET/POST return 503 without META_APP_SECRET and META_VERIFY_TOKEN. Simulator works in non-production."))
  } elseif ($problems.Count -gt 0) {
    $results.Add((Add-Result "meta" "webhook" "INCOMPLETE" $problems "META_APP_ID, META_APP_SECRET and META_VERIFY_TOKEN are required; META_PAGE_ACCESS_TOKEN is optional."))
  } else {
    $results.Add((Add-Result "meta" "webhook" "READY" @() "Credentials structurally complete; verify https://<api-host>/v1/webhooks/meta with an owner-approved Meta test lead."))
  }
}

# ---- Object storage (S3-compatible) ---------------------------------------
if ($selected -contains "storage") {
  $mode = Get-Mode "OBJECT_STORAGE_PROVIDER" "mock"
  if ($mode -eq "mock") {
    $results.Add((Add-Result "storage" "mock" "MOCK" @() "Metadata only; bytes are not uploaded."))
  } elseif ($mode -ne "s3") {
    $results.Add((Add-Result "storage" $mode "INCOMPLETE" @("OBJECT_STORAGE_PROVIDER=unsupported-value") "Allowed providers: mock, s3."))
  } else {
    $specs = @(
      @{ Name = "OBJECT_STORAGE_BUCKET"; Kind = "any" },
      @{ Name = "OBJECT_STORAGE_REGION"; Kind = "any" },
      @{ Name = "OBJECT_STORAGE_ACCESS_KEY"; Kind = "any" },
      @{ Name = "OBJECT_STORAGE_SECRET_KEY"; Kind = "any" }
    )
    $endpoint = Get-EnvValue "OBJECT_STORAGE_ENDPOINT"
    if (-not [string]::IsNullOrWhiteSpace($endpoint)) { $specs += @{ Name = "OBJECT_STORAGE_ENDPOINT"; Kind = "url" } }
    $problems = @(Get-ProblemList $specs)
    if ($problems.Count -gt 0) {
      $results.Add((Add-Result "storage" "s3" "INCOMPLETE" $problems "Bucket, region, access key and secret key are required for OBJECT_STORAGE_PROVIDER=s3."))
    } else {
      $results.Add((Add-Result "storage" "s3" "BLOCKED" @() "Credentials supplied, but the S3 provider still throws IntegrationUnavailableError: upload presigning needs @aws-sdk/client-s3 + @aws-sdk/s3-request-presigner before this can go live."))
    }
  }
}

# ---- CRM webhook -----------------------------------------------------------
if ($selected -contains "crm") {
  $mode = Get-Mode "CRM_PROVIDER" "mock"
  if ($mode -eq "mock" -or $mode -eq "disabled") {
    $results.Add((Add-Result "crm" $mode ($(if ($mode -eq "mock") { "MOCK" } else { "DISABLED" })) @() "Mock sync completes jobs locally; nothing leaves the server."))
  } elseif ($mode -ne "webhook") {
    $results.Add((Add-Result "crm" $mode "INCOMPLETE" @("CRM_PROVIDER=unsupported-value") "Allowed providers: mock, webhook, disabled."))
  } else {
    $specs = @(
      @{ Name = "CRM_WEBHOOK_URL"; Kind = "httpsurl" },
      @{ Name = "CRM_API_KEY"; Kind = "any"; Optional = $true }
    )
    $problems = @(Get-ProblemList $specs)
    if ($problems.Count -gt 0) {
      $results.Add((Add-Result "crm" "webhook" "INCOMPLETE" $problems "CRM_WEBHOOK_URL must be an https endpoint; CRM_API_KEY is optional (sent as bearer token)."))
    } else {
      $results.Add((Add-Result "crm" "webhook" "READY" @() "Endpoint structurally complete; confirm payload/response contract with the CRM before sending real leads."))
    }
  }
}

# ---- Razorpay (optional, legacy billing backend) ---------------------------
if ($selected -contains "razorpay") {
  $specs = @(
    @{ Name = "RAZORPAY_KEY_ID"; Kind = "any" },
    @{ Name = "RAZORPAY_KEY_SECRET"; Kind = "any" },
    @{ Name = "RAZORPAY_WEBHOOK_SECRET"; Kind = "any" },
    @{ Name = "RAZORPAY_PLAN_PILOT"; Kind = "any" },
    @{ Name = "RAZORPAY_PLAN_STANDARD"; Kind = "any" },
    @{ Name = "RAZORPAY_PLAN_PROFESSIONAL"; Kind = "any" }
  )
  $any = Test-HasAny @("RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "RAZORPAY_PLAN_PILOT", "RAZORPAY_PLAN_STANDARD", "RAZORPAY_PLAN_PROFESSIONAL")
  $problems = @(Get-ProblemList $specs)
  if (-not $any) {
    $results.Add((Add-Result "razorpay" "unconfigured" "PENDING" @() "Optional. Subscription/plans UI was removed for the single-organization build; backend billing routes remain but are unused."))
  } elseif ($problems.Count -gt 0) {
    $results.Add((Add-Result "razorpay" "razorpay" "INCOMPLETE" $problems "All six Razorpay values are needed if billing is ever enabled."))
  } else {
    $results.Add((Add-Result "razorpay" "razorpay" "READY" @() "Billing configuration structurally complete (optional)."))
  }
}

# ---- Output ----------------------------------------------------------------
$incomplete = @($results | Where-Object { $_.Status -eq "INCOMPLETE" })
$notReady = @($results | Where-Object { $_.Status -ne "READY" })

if ($AsJson) {
  [PSCustomObject]@{
    envFile = $EnvFile
    duplicateKeys = @($duplicates)
    results = @($results)
    incompleteCount = $incomplete.Count
    notReadyCount = $notReady.Count
    strict = [bool]$Strict
  } | ConvertTo-Json -Depth 5
} else {
  Write-Host "Integration credential preflight (values are never printed)" -ForegroundColor Cyan
  Write-Host ("Env file: {0}" -f $EnvFile)
  if ($duplicates.Count -gt 0) {
    Write-Host ("WARNING: duplicate env keys found (key names only): {0}. Last value wins; clean duplicates." -f ($duplicates -join ", ")) -ForegroundColor Yellow
  }
  Write-Host ""
  foreach ($row in $results) {
    $color = switch ($row.Status) {
      "READY" { "Green" }
      "INCOMPLETE" { "Red" }
      "BLOCKED" { "Magenta" }
      default { "DarkGray" }
    }
    $line = "{0,-10} {1,-14} {2,-10}" -f $row.Group, $row.Mode, $row.Status
    if ($row."Missing/Invalid (names only)") { $line += " " + $row."Missing/Invalid (names only)" }
    Write-Host $line -ForegroundColor $color
    if ($row.Notes) { Write-Host ("           {0}" -f $row.Notes) -ForegroundColor DarkGray }
  }
  Write-Host ""
  $counts = @($results | Group-Object Status | ForEach-Object { "{0}={1}" -f $_.Name, $_.Count })
  Write-Host ("Summary: {0}. INCOMPLETE={1}." -f ($counts -join ", "), $incomplete.Count)
  Write-Host "No credential values were printed. This is a structural preflight only; live verification still requires owner-approved test targets."
}

if ($Strict -and $notReady.Count -gt 0) { exit 1 }
if ($incomplete.Count -gt 0) { exit 1 }
exit 0
