#!/bin/sh
# Starts the private proof-of-work network (5 geth nodes) and deploys the contracts on first run.
# Run from anywhere:  sh network/start-network.sh
set -e
cd "$(dirname "$0")"

docker compose up -d

rpc() { # rpc <port> <method> [params-json]
  curl -s -H 'Content-Type: application/json' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$2\",\"params\":${3:-[]}}" "http://127.0.0.1:$1" |
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const r=JSON.parse(s).result;console.log(typeof r=="string"?r:JSON.stringify(r))}catch(e){console.log("")}})'
}
hex() { node -e "console.log(parseInt('$1',16))"; }

echo "Waiting for the nodes..."
i=0; until [ -n "$(rpc 8545 net_peerCount)" ] || [ $i -ge 60 ]; do sleep 1; i=$((i+1)); done
echo "Alice's node has $(hex "$(rpc 8545 net_peerCount)") peers"

address=$(node -e 'console.log(require("../ui/data.json").contract_address)')
if [ "$(rpc 8545 eth_getCode "[\"$address\",\"latest\"]")" = "0x" ]; then
  echo "Contracts not on this chain yet: mining and deploying (first run generates the ~1 GB mining dataset, a few minutes)..."
  [ -d node_modules/solc ] || npm install --silent
  node --stack-size=65500 --no-warnings deploy-contracts.js
fi

# After a restart geth ignores gossiped transactions until it sees a new block: mine one to wake every node up.
echo "Mining one warm-up block..."
head=$(hex "$(rpc 8549 eth_blockNumber)")
rpc 8548 miner_start "[1]" > /dev/null
i=0; while [ "$(hex "$(rpc 8549 eth_blockNumber)")" -le "$head" ] && [ $i -lt 240 ]; do sleep 0.5; i=$((i+1)); done
rpc 8548 miner_stop > /dev/null

echo
echo "Network is up. Start the UI with:  cd ui && python serve.py"
echo "Then open http://127.0.0.1:8000/transaction_simulation_dashboard.html"
