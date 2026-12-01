$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$evalPython = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $evalPython)) {
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        uv venv --python 3.11 .venv
        if ($LASTEXITCODE -ne 0) { throw 'Could not create Python environment.' }
    } elseif (Get-Command py -ErrorAction SilentlyContinue) {
        py -3.11 -m venv .venv
        if ($LASTEXITCODE -ne 0) { throw 'Python 3.11 is required.' }
    } else {
        throw 'Install Python 3.11 or uv, then run this script again.'
    }
}
if (Get-Command uv -ErrorAction SilentlyContinue) {
    uv pip install --python $evalPython -r requirements.txt
} else {
    & $evalPython -m pip install -r requirements.txt
}
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed. See the error above.' }
Write-Host 'EvalOps: http://127.0.0.1:8075 — keep this window open. Press Ctrl+C to stop.'
& $evalPython -m evalops serve
