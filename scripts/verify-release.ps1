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
Run-Check "Web Build" "$root\apps\web" "npm run build"

Write-Host "`n========== RELEASE SUMMARY ==========" -ForegroundColor Cyan
$results | Format-Table -AutoSize

if ($results.Status -contains "FAIL") {
    Write-Host "RELEASE CHECKS FAILED" -ForegroundColor Red
    exit 1
}

Write-Host "ALL RELEASE CHECKS PASSED" -ForegroundColor Green
exit 0