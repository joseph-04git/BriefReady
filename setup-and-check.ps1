$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed (exit $LASTEXITCODE)" }
}
Invoke-Checked 'npm.cmd' @('ci')
Invoke-Checked 'npm.cmd' @('audit')
Invoke-Checked 'npm.cmd' @('audit','--omit=dev')
Invoke-Checked 'npx.cmd' @('tsc','--noEmit')
Invoke-Checked 'npm.cmd' @('run','lint')
Invoke-Checked 'npm.cmd' @('test')
Invoke-Checked 'npm.cmd' @('run','build')
Write-Host 'All checks passed.'
