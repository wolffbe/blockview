# blockview

A dashboard that shows, step by step, how a blockchain transaction travels through an
Ethereum network: from the sender's node, through two competing miners and the proof of
work, to every node holding the new block.

> **This is a slightly improved version of the original dashboard** from my second project
> paper (Projektarbeit 2, DHBW Stuttgart, January 2018):
> *Konzeptualisierung und Implementierung eines Dashboards zur Darstellung von
> Blockchain-Transaktionen auf Basis eines IoT-Showcases*
> (Conceptualization and implementation of a dashboard to visualize blockchain transactions
> based on an IoT showcase).
>
> The layout, pictures and the six animated steps are the 2018 originals. The main change is
> that the steps now really happen on a small private blockchain instead of being a pseudo
> animation. The paper's evaluation (chapter 9) named this as the open point. See
> [What changed since 2018](#what-changed-since-2018).

![The transaction simulation dashboard after a cleaning confirmation: Miner 1 won block #8, and the card on the right shows what happened on the chain in each of the six steps](docs/dashboard.png)

## The showcase

In the original IoT showcase a cleaning robot takes jobs through an Ethereum smart contract.
Alice or Bob order a cleaning job and pay for it in Ether, and the robot reports the job as
done. The transaction simulation dashboard explains what happens on the blockchain for each
of these transactions:

1. **Queue Transaction**: the sender's node signs the transaction and sends it to the network.
2. **Block Preparation**: both miners put it into their candidate block.
3. **Proof of Work**: both miners race (real ethash mining), and the first valid nonce wins.
4. **Communication of Solution**: the winning block is sent to the other miner.
5. **Verification of Solution**: the other miner checks the proof of work, runs the block and accepts it.
6. **Broadcast of Block**: every node has the block. The balances, block reward and fee are read back.

The payment page (`index.html`, "Dashboard 1" in the paper) is the original job form of the
showcase. Each page links to the other.

## Run it

Needs Docker, Node.js and Python 3.

```sh
# Windows
powershell -ExecutionPolicy Bypass -File network\start-network.ps1
# macOS / Linux
sh network/start-network.sh

cd ui
python serve.py
```

Then open http://127.0.0.1:8000/transaction_simulation_dashboard.html, click **Cleaning
Request Alice** and watch the steps run.

The first start takes a few minutes. The miners build the ~1 GB ethash dataset, and the
contracts get compiled and deployed. Later starts take seconds.

| Node | Role | RPC (localhost only) |
|---|---|---|
| Alice | user, full node | 127.0.0.1:8545 |
| Bob | user, full node | 127.0.0.1:8546 |
| Robot | robot owner (sends the cleaning confirmation) | 127.0.0.1:8547 |
| Miner 1 | miner | 127.0.0.1:8548 |
| Miner 2 | miner | 127.0.0.1:8549 |

To stop the network, run `docker compose -f network/docker-compose.yml down`. Add `-v` to wipe the chain.

## Using the dashboard

- **Cleaning Request Alice / Bob** sends a `newJob` transaction that pays the robot contract for a 45 s job.
- **Cleaning Confirmation** is a separate transaction from the robot owner. It marks the open
  request as done and pays no Ether. It can only be clicked while a request is open.
- The six steps run on their own. Each step starts only after the previous one has really
  happened on the chain. The card on the right shows the real data for each step: tx hash,
  block number, nonce, which miner won, and the fee.
- While a transaction runs, the switch to the payment page is locked. If the page is reloaded or
  closed mid-way anyway, the miners are told to stop. The next time the dashboard opens, it first
  mines any transaction that was left waiting, so the next run starts clean.
- Mining runs only while step 3 is running, so the chain stays still between demos. That
  matches the paper's point that real test networks are too fast to explain live.

## What changed since 2018

| 2018 original | blockview |
|---|---|
| Steps are a pseudo animation. Only step 1 sends a transaction (single Parity dev node, instant seal) | All six steps happen for real on a 5-node proof-of-work network (geth, ethash) |
| Miner 1 always "wins" | Both miners race, and the animation follows the real winner. A same-height tie (fork) is settled by mining one more block |
| Radio buttons + six step buttons + Restart button | Three transaction buttons. The steps run automatically and are logged live |
| Confirmation possible at any time | Only while a cleaning request is open |
| Two animation speeds | One speed that is easy to follow |
| Company name and logo | Removed |
| Fixed pixel layout that is cut off on wide screens | Scales to the window |
| Balances and fees from a fixed node | Read live from the chain. Fees are shown under the miner that earned them |

## Repository layout

```
contracts/   Robot.sol (cleaning jobs), Socket.sol (smart socket, not used by the dashboard)
network/     docker-compose for the 5 geth nodes, genesis, demo keystore, deploy + start scripts
ui/          payment page (index.html) and the transaction simulation dashboard
  lib/       dashboard script, styles and pictures
  vendor/    jQuery 3.2, web3.js 0.17, Bootstrap 3 (with their licenses)
```

## Demo keys only

The keystore, node keys and the password in `ui/data.json` (`admin12345`) belong to a
throw-away local test chain (chain id 2017). The RPC ports listen on 127.0.0.1 only. Never
use these keys or this setup on a public network.
