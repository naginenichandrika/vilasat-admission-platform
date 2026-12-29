param(
    [switch]$WithQaFixtures,
    [switch]$WithFullQa
)

$ErrorActionPreference = "Continue"
$results = @()

function Run-Check {
    param (
        [string]$Name,
        [string]$Path,
        [string]$Command
    )

    Write-Host "`n========== $Name ==========" -ForegroundColor Cyan
    Push-Location $Path
    try {
        Invoke-Expression $Command
        $success = ($LASTEXITCODE -eq 0)

        if ($success) {
            Write-Host "PASS: $Name" -ForegroundColor Green
        } else {
            Write-Host "FAIL: $Name" -ForegroundColor Red
        }

        $script:results += [PSCustomObject]@{
            Check = $Name
            Status = if ($success) { "PASS" } else { "FAIL" }
        }
    }
    catch {
        Write-Host "FAIL: $Name - $_" -ForegroundColor Red
        $script:results += [PSCustomObject]@{
            Check = $Name
            Status = "FAIL"
        }
    }
    finally {
        Pop-Location
    }
}

$root = Split-Path -Parent $PSScriptRoot

Run-Check "API TypeScript" "$root\apps\api" "npx tsc --noEmit"
Run-Check "API Tests" "$root\apps\api" "npm test"
Run-Check "API Build" "$root\apps\api" "npm run build"
Run-Check "Web Tests" "$root\apps\web" "npm test"
Run-Check "Web Build" "$root\apps\web" "npm run build"

if ($WithQaFixtures -or $WithFullQa) {
    # Requires a running local API and a non-production test database.
    Run-Check "QA Fixtures Seed" "$root\apps\api" "npm run fixtures:seed"
    Run-Check "QA Fixtures Verify" "$root\apps\api" "npm run fixtures:verify"
}

if ($WithFullQa) {
    # API must already be running with mock providers and QA_API_URL configured.
    Run-Check "Feature Completion Smoke" "$root\apps\api" "npx tsx src/qa/verifyFeatureCompletion.ts"
    Run-Check "Synthetic Scale Benchmark" "$root\apps\api" "npm run benchmark:scale"
}

Write-Host "`n========== RELEASE SUMMARY ==========" -ForegroundColor Cyan
$results | Format-Table -AutoSize

if ($results.Status -contains "FAIL") {
    Write-Host "RELEASE CHECKS FAILED" -ForegroundColor Red
    exit 1
}

Write-Host "ALL RELEASE CHECKS PASSED" -ForegroundColor Green
exit 0
