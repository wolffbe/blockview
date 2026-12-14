# AGENTS.md

Notes for coding agents working on blockview. Read README.md first for what the project is.

## What this is

- A 2018 student dashboard (DHBW project paper, "Projektarbeit 2"), revived and slightly improved.
- It visualizes Ethereum transactions from an IoT showcase. In the showcase a cleaning robot
  takes paid jobs through the smart contract `contracts/Robot.sol`.
- Keep the 2018 look: layout, pictures, the six step names and the jQuery animations. Improvements
  should make it more real or clearer. They should not redesign it.
- No company branding (name, logo or fonts of the original employer). It was removed on purpose.

## Architecture

- **Network** (`network/`):
  - Five geth 1.10.26 containers on a private proof-of-work (ethash) chain: alice, bob, robot,
    miner1 and miner2. Chain id/network id 2017. Difficulty is low (0x20000), so blocks take seconds.
  - Peers are static (`static-nodes.json`, fixed IPs 172.28.0.11-13/21/22, node keys in
    `nodes.json` and `docker-compose.yml`). Discovery is off.
  - Forks are configured up to Berlin, **not London**. That means no base fee: the whole
    gasPrice goes to the miner. The block reward is 2 ETH.
  - The miners only mine on demand (`miner_start` / `miner_stop` over RPC). Nothing mines
    between transactions.
  - Both miners share the ethash DAG volume `dag` (~1 GB, built on first start in ~1-3 min).
- **Accounts:** Alice, Bob and Init/robot owner have keyfiles in `network/keystore`
  (password `admin12345`).
  - Each user node holds all three keys. The dashboard always sends from the sender's *own*
    node (`personal_sendTransaction`), so the transaction really starts at that node.
  - The miners' etherbases are listed in `ui/data.json` under `miners`.
- **Contracts:**
  - Solidity 0.4.x, compiled with solc-js 0.4.24 by `network/deploy-contracts.js`. It needs
    `node --stack-size=65500`, or solc fails with "Maximum call stack size exceeded".
  - The deploy script deploys from Init (nonces 0 and 1, so the addresses on a fresh chain
    are always the same) and rewrites `ui/data.json`.
- **UI** (`ui/`): static files, served by `serve.py` (no-cache, port 8000).
  - `index.html` + `ui.js` + `blockchain.js` + `data.js`: the original payment page
    ("Dashboard 1"). Its job requests are mined by asking Miner 1 to mine.
  - `transaction_simulation_dashboard.html` + `lib/transaction_simulation_dashboard.js` + `lib/style.css`:
    the dashboard this repo is about.
  - web3.js **0.x** (synchronous calls through `HttpProvider`) for reads and contract encoding.
    Per-node JSON-RPC goes through `fetch`; see `rpc(node, method, params)`.

## The contract

- `newJob(durationInSeconds)` is payable. The price is `pricePerMinute * duration / 60`;
  the dashboard uses 45 s.
- Status enum: `Pending, Travelling, Cleaning, Charging, Done` (0-4).
- The cleaning confirmation is its own transaction: `setRequestStatus(id, 4)` from the robot
  owner via the Robot node. It pays no Ether.
- `getCurrentRequestId()` **throws** when no request is open. The dashboard uses this
  (try/catch) to set `has_open_request`, which enables or disables the Cleaning Confirmation button.
- web3 0.x returns BigNumbers. Call `.toNumber()` before passing an id back into a contract
  call, otherwise web3 mistakes it for an options argument.

## Dashboard script structure (`ui/lib/transaction_simulation_dashboard.js`)

- **Top: config and balances.**
  - Loads `data.json` synchronously.
  - `refresh_chain_state()` runs every 2 s. It updates balances, the request price, `has_open_request` and the status line.
- **Middle: "REAL BLOCKCHAIN STEPS".** One async function per step (`chain_queue`,
  `chain_block_preparation`, `chain_pow`, `chain_communication`, `chain_verification`,
  `chain_broadcast`).
  - Each one is wrapped by `run_step(n, title, fn)`. That writes into the steps card
    (`#step_rowN`) and stores the promise in `chain_step`.
  - The shared state is in `flow` (tx, receipt, block, winner, fork, ...).
- **Bottom: animation.**
  - `choose(kind)` starts a flow, and `auto_run()` clicks the hidden step buttons one after another.
  - Each step's animation function shows the next step button only when **both** its animation and
    `chain_step` are done (`reveal_after_chain`). That is how the picture stays in sync with
    the chain. Keep this rule when changing steps.
- **Winner-aware animation:**
  - `flow.winner` (1 or 2) comes from `block.miner`.
  - Elements that exist only for "Miner 2 wins" are the mirror images `miner2_powsolution1-4`,
    `miner1_pow_verification`, `b4miner1_*` and `transaction4miner1_*`.
  - Positions are in `vw` with `position: fixed` inside `#stage`. `#stage` is scaled with a
    CSS transform to fit the window height (`fitStage()` in the HTML).
- **Slots:** a Cleaning Confirmation right after a request continues the same picture (block
  slot 2). Anything else resets the picture.
- **Fork handling:** if both miners find a block at the same height, `chain_pow` mines one more
  block on Miner 1 until both agree, then re-reads the receipt.

## Gotchas (learned the hard way)

- **Use `127.0.0.1`, never `localhost`, for RPC.** On Windows `localhost` resolves to `::1`,
  and Docker Desktop's IPv6 port forward can hang. The page then freezes in synchronous web3 calls.
- **geth ignores gossiped transactions after a restart until it sees a new block.** The start
  scripts mine one warm-up block for this reason. `chain_queue` also re-sends the raw transaction
  directly to a miner that has not got it after 3 s.
- **Image file names must be lower-case** and match the references exactly. The original repo
  had `bob.PNG` and friends, which break on case-sensitive servers.
- **Browser caching:** `serve.py` sends `no-store`. If you serve another way, force-reload.
- **Git Bash on Windows** rewrites container paths like `/dag`. Prefix the command with
  `MSYS_NO_PATHCONV=1` when you run `docker` commands with absolute container paths.
- **A full flow takes ~40-60 s** (animation steps ~5 s each, plus the 45 s robot progress bar
  for requests). Browser automation tools with short timeouts should start the flow, then poll
  the page state (`anim.state`, `flow`, `.log-step.done/.failed`) instead of awaiting it.
- A failed step (`.log-step.failed`) unlocks the transaction buttons again, so the user can retry.
- **Interrupted flows.** Leaving or reloading the page kills the flow mid-way. The defences are:
  - The payment-page button is disabled while `anim.state == "running"`.
  - A `pagehide` handler sends `miner_stop` to both miners with `fetch(..., {keepalive: true})`.
    Otherwise they would mine forever.
  - On load, `finish_leftovers()` mines any transaction still in the pools. Otherwise it would
    slip into the next flow's block.
  - Both pages have a `pagehide` handler: `blockchain.js` has one for the payment page.
- **Steps card height:** all six rows must fit without scrolling. Details are clamped to two
  lines, and the full text is in the row's `title` tooltip. If you add text, check that
  `#chain_log_list` has `scrollHeight == clientHeight`.

## Checking a change

1. Start the network: `network/start-network.ps1` or `network/start-network.sh`.
2. Serve the UI: `cd ui && python serve.py`.
3. Run Cleaning Request Alice, then Cleaning Confirmation. Expect: all six rows end green,
   the confirmation button turns grey once no request is open, and the block number goes up
   by one per transaction.
4. Repeat until both miners have won at least once. The animation must follow the winner.
5. Cross-check on the chain, for example with
   `curl -s -X POST -H "Content-Type: application/json" --data '{"jsonrpc":"2.0","id":1,"method":"eth_getBlockByNumber","params":["latest",false]}' http://127.0.0.1:8549`.
   Also check that the txpool is empty after a flow (`txpool_status`).
