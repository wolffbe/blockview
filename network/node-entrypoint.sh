#!/bin/sh
# Initialise the chain on first start, then run geth.
set -e
if [ ! -d /data/geth/chaindata ]; then
  geth --datadir /data init /setup/genesis.json
fi
mkdir -p /data/geth
cp /setup/static-nodes.json /data/geth/static-nodes.json

EXTRA=""
if [ -n "$ETHERBASE" ]; then
  EXTRA="--miner.etherbase $ETHERBASE --ethash.dagdir /dag --ethash.dagsondisk 1"
fi

exec geth --datadir /data --networkid 2017 --syncmode full --nodiscover \
  --nodekeyhex "$NODEKEY" --port 30303 \
  --keystore /setup/keystore \
  --http --http.addr 0.0.0.0 --http.port 8545 \
  --http.api eth,net,web3,personal,txpool,miner,admin \
  --http.corsdomain "*" --http.vhosts "*" \
  --allow-insecure-unlock \
  --miner.gasprice 1000000000 \
  $EXTRA
