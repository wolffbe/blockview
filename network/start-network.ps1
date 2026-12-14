# Starts the private proof-of-work network (5 geth nodes) and deploys the contracts on first run.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File .\network\start-network.ps1
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $here

docker compose up -d
if ($LASTEXITCODE -ne 0) { throw "docker compose up failed (is Docker running? is another network using ports 8545-8549 or subnet 172.28.0.0/16?)" }

function Invoke-Rpc($port, $method, $params = @()) {
    $body = @{ jsonrpc = "2.0"; id = 1; method = $method; params = $params } | ConvertTo-Json -Compress
    (Invoke-RestMethod -Uri "http://127.0.0.1:$port" -Method Post -ContentType "application/json" -Body $body).result
}

Write-Host "Waiting for the nodes..."
for ($i = 0; $i -lt 60; $i++) {
    try { if ((Invoke-Rpc 8545 "net_peerCount") -ne $null) { break } } catch {}
    Start-Sleep -Seconds 1
}
Write-Host ("Alice's node has {0} peers" -f [Convert]::ToInt32((Invoke-Rpc 8545 "net_peerCount"), 16))

# Deploy the contracts once (first start of a fresh network).
$data = Get-Content "..\ui\data.json" -Raw | ConvertFrom-Json
$code = Invoke-Rpc 8545 "eth_getCode" @($data.contract_address, "latest")
if ($code -eq "0x") {
    Write-Host "Contracts not on this chain yet: mining and deploying (first run generates the ~1 GB mining dataset, a few minutes)..."
    if (-not (Test-Path "node_modules\solc")) { npm install --silent }
    node --stack-size=65500 --no-warnings deploy-contracts.js
}

# After a restart geth ignores gossiped transactions until it sees a new block: mine one to wake every node up.
Write-Host "Mining one warm-up block..."
$head = [Convert]::ToInt32((Invoke-Rpc 8549 "eth_blockNumber"), 16)
Invoke-Rpc 8548 "miner_start" @(1) | Out-Null
for ($i = 0; $i -lt 240; $i++) {
    if ([Convert]::ToInt32((Invoke-Rpc 8549 "eth_blockNumber"), 16) -gt $head) { break }
    Start-Sleep -Milliseconds 500
}
Invoke-Rpc 8548 "miner_stop" | Out-Null

Write-Host ""
Write-Host "Network is up. Start the UI with:  cd ..\ui; python serve.py"
Write-Host "Then open http://127.0.0.1:8000/transaction_simulation_dashboard.html"
