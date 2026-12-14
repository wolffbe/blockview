/* GLOBAL VARIABLES */

/* Web3 */

/* Always use the IPv4 loopback: "localhost" can resolve to ::1, where Docker's port forward to Parity hangs and freezes the page. */
var web3 = new Web3(new Web3.providers.HttpProvider("http://127.0.0.1:8545"));

/* Movement Speed and Fader Time */

var queue_time;
var fader_time;

/* Configuration (accounts, contract address and ABI) from data.json */

var config = null;
$.ajax('data.json', { dataType: "json", async: false, success: function (d) { config = d; } });

function findUser(name) {
    for (var i = 0; i < config.users.length; i++) {
        if (config.users[i].name == name) return config.users[i];
    }
    return null;
}

var user_alice = findUser("Alice");
var user_bob = findUser("Bob");
var user_robot_owner = config.users[config.contract_owner];

var robot_contract = web3.eth.contract(config.contract_ABI).at(config.contract_address.toLowerCase());

/* Duration of the cleaning job requested from the dashboard (seconds) */

var job_duration = 45;

/* Account Addresses */

var address_alice = user_alice.address;
var address_bob = user_bob.address;
var address_robot = config.contract_address;
/* Miner accounts (etherbase of the two mining nodes, see data.json / ACC.txt) */
var address_miner1 = config.miners.miner1;
var address_miner2 = config.miners.miner2;

/* Balances of Nodes and Payments (read from the chain) */

var balance_alice = 0;
var balance_bob = 0;
var balance_robot = 0;
var balance_miner1 = 0;
var balance_miner2 = 0;

var robot_payment = 0;     /* price of a job_duration request, from the contract */
var last_tx_hash = null;

function ether(wei) {
    return roundNumber(web3.fromWei(wei, "ether").toNumber(), 4);
}

function refresh_chain_state() {
    try {
        balance_alice = ether(web3.eth.getBalance(address_alice));
        balance_bob = ether(web3.eth.getBalance(address_bob));
        balance_robot = ether(web3.eth.getBalance(address_robot));
        balance_miner1 = ether(web3.eth.getBalance(address_miner1));
        balance_miner2 = ether(web3.eth.getBalance(address_miner2));
        robot_payment = ether(robot_contract.pricePerMinute().times(job_duration).dividedBy(60).ceil());
        try { robot_contract.getCurrentRequestId(); has_open_request = true; } catch (e) { has_open_request = false; }
        $("#chain_status").text("Connected to chain at block #" + web3.eth.blockNumber
            + (last_tx_hash ? " | last transaction: " + last_tx_hash : ""));
    } catch (e) {
        $("#chain_status").text("Not connected to the blockchain node at 127.0.0.1:8545: " + e.message);
    }
    cost_output();
}

/* ===== REAL BLOCKCHAIN STEPS =====
   Each dashboard step performs or observes the real event on the private
   proof-of-work network (5 geth nodes, see network/). The next step's
   button only appears once the real event has happened. */

var NODES = config.nodes;   /* RPC ports: alice, bob, robot, miner1, miner2 */
var NODE_NAMES = { alice: "Alice's node", bob: "Bob's node", robot: "the Robot's node", miner1: "Miner 1", miner2: "Miner 2" };
var flow = null;            /* state of the transaction currently being walked through */
var chain_step = Promise.resolve();

/* Safety net: if the page is closed or reloaded anyway, make sure no miner is left mining */
window.addEventListener("pagehide", function () {
    ["miner1", "miner2"].forEach(function (m) {
        fetch("http://127.0.0.1:" + NODES[m], {
            method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "miner_stop", params: [] })
        }).catch(function () {});
    });
});

function rpc(node, method, params) {
    return fetch("http://127.0.0.1:" + NODES[node], {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: method, params: params || [] })
    }).then(function (r) { return r.json(); }).then(function (j) {
        if (j.error) throw new Error(method + ": " + j.error.message);
        return j.result;
    });
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function short(h) { return h ? h.slice(0, 10) + "..." + h.slice(-6) : ""; }
function hexToInt(h) { return parseInt(h, 16); }

async function waitFor(fn, timeoutMs, label) {
    var t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
        var v = await fn();
        if (v) return v;
        await sleep(150);
    }
    throw new Error("Timed out waiting for " + label);
}

/* --- Blockchain log card --- */

function log_reset() {
    $("#chain_log_list .log-step").removeClass("running done failed").removeAttr("title").find(".log-detail").text("");
}
function log_step(n, title) {
    var li = $("#step_row" + n);
    li.removeClass("done failed").addClass("running");
    li.find(".log-detail").text(title + "...");
    return {
        detail: function (text) { li.find(".log-detail").text(text); li.attr("title", text); },
        done: function (text) { li.removeClass("running").addClass("done"); if (text !== undefined) { li.find(".log-detail").text(text); li.attr("title", text); } },
        fail: function (text) { li.removeClass("running").addClass("failed"); li.find(".log-detail").text(text); li.attr("title", text); }
    };
}

/* Show the next step button only once the animation AND the real chain event are done */
function reveal_after_chain(selector) {
    chain_step.then(function () { $(selector).show(); });
}

function run_step(n, title, work) {
    var entry = log_step(n, title);
    chain_step = chain_step.then(function () { return work(entry); }).catch(function (e) {
        console.error(e);
        entry.fail("Failed: " + e.message);
        /* unlock the transaction buttons so the user can try again */
        if (typeof anim !== "undefined") { anim.state = "idle"; anim.used = true; }
        throw e;
    });
    chain_step.catch(function () {});
    return chain_step;
}

/* Step 1: the user's own node signs and sends the transaction; it spreads to both miners */
function chain_queue(kind) {
    var who, from, data, value = "0x0";
    if (kind == "alice" || kind == "bob") {
        var user = (kind == "alice") ? user_alice : user_bob;
        who = kind; from = user;
        data = robot_contract.newJob.getData(job_duration);
        value = "0x" + robot_contract.pricePerMinute().times(job_duration).dividedBy(60).ceil().toString(16);
    } else {
        var id = robot_contract.getCurrentRequestId().toNumber();   /* throws if there is no open request */
        who = "robot"; from = user_robot_owner;
        data = robot_contract.setRequestStatus.getData(id, 4 /* Done */);
    }
    flow = { kind: kind, node: who };
    return run_step(1, "Transaction sent from " + NODE_NAMES[who], async function (entry) {
        var t0 = Date.now();
        flow.tx = await rpc(who, "personal_sendTransaction",
            [{ from: from.address, to: config.contract_address, data: data, value: value, gas: "0x493E0" }, from.password]);
        last_tx_hash = flow.tx;
        entry.detail("Tx " + short(flow.tx) + " - spreading to the miners...");
        var resent = [];
        await waitFor(async function () {
            var missing = [];
            for (var m of ["miner1", "miner2"]) {
                if (!(await rpc(m, "eth_getTransactionByHash", [flow.tx]))) missing.push(m);
            }
            /* A node that restarted ignores gossip until it sees a new block: hand it the signed transaction directly */
            if (missing.length && Date.now() - t0 > 3000) {
                var raw = await rpc(who, "eth_getRawTransactionByHash", [flow.tx]);
                for (var m2 of missing) {
                    if (resent.indexOf(m2) < 0) { await rpc(m2, "eth_sendRawTransaction", [raw]).catch(function () {}); resent.push(m2); }
                }
            }
            return missing.length == 0;
        }, 30000, "the transaction to reach the miners");
        entry.done("Tx " + short(flow.tx) + " signed by " + NODE_NAMES[who] + "; reached Miner 1 and Miner 2 after " + (Date.now() - t0) + " ms"
            + (resent.length ? " (re-sent directly to " + resent.map(function (m) { return NODE_NAMES[m]; }).join(" and ") + ")" : ""));
    });
}

/* Step 2: each miner puts the pending transaction into its candidate block */
function chain_block_preparation() {
    return run_step(2, "Both miners prepare a candidate block", async function (entry) {
        var already = await rpc("miner1", "eth_getTransactionReceipt", [flow.tx]);
        if (already) { flow.preMined = already; entry.done("Already mined in block #" + hexToInt(already.blockNumber) + " (another page started mining)"); return; }
        var p1 = await waitFor(async function () {
            var b = await rpc("miner1", "eth_getBlockByNumber", ["pending", false]);
            return b && b.transactions.indexOf(flow.tx) >= 0 ? b : null;
        }, 15000, "Miner 1's candidate block");
        var p2 = await rpc("miner2", "eth_getBlockByNumber", ["pending", false]);
        flow.blockNumber = hexToInt(p1.number);
        entry.done("Miner 1's candidate block #" + flow.blockNumber + " holds " + p1.transactions.length + " transaction(s), including yours"
            + (p2 && p2.transactions.indexOf(flow.tx) >= 0 ? "; Miner 2's candidate holds it too" : ""));
    });
}

/* Step 3: both miners hash (real ethash proof of work); the first to find a valid nonce wins */
function chain_pow() {
    return run_step(3, "Miner 1 and Miner 2 race for the proof of work", async function (entry) {
        var receipt = flow.preMined;
        if (!receipt) {
            var t0 = Date.now();
            await Promise.all([rpc("miner1", "miner_start", [1]), rpc("miner2", "miner_start", [1])]);
            try {
                receipt = await waitFor(async function () {
                    entry.detail("Both miners hashing... " + ((Date.now() - t0) / 1000).toFixed(1) + " s");
                    var r1 = await rpc("miner1", "eth_getTransactionReceipt", [flow.tx]);
                    return r1 || rpc("miner2", "eth_getTransactionReceipt", [flow.tx]);
                }, 180000, "a miner to find a block");
            } finally {
                await Promise.all([rpc("miner1", "miner_stop", []), rpc("miner2", "miner_stop", [])]);
            }
            flow.powSeconds = ((Date.now() - t0) / 1000).toFixed(1);
        }

        /* If both miners found a block at the same height, the network briefly disagrees (a fork).
           Mining one more block settles which chain everyone follows. */
        flow.fork = false;
        for (var attempt = 0; attempt < 3; attempt++) {
            await sleep(400);
            var h1 = await rpc("miner1", "eth_getBlockByNumber", [receipt.blockNumber, false]);
            var h2 = await rpc("miner2", "eth_getBlockByNumber", [receipt.blockNumber, false]);
            if (h1 && h2 && h1.hash == h2.hash) break;
            flow.fork = true;
            entry.detail("Both miners found block #" + hexToInt(receipt.blockNumber) + " at the same time - a fork! Mining one more block to settle it...");
            var target = hexToInt(receipt.blockNumber) + 1;
            await rpc("miner1", "miner_start", [1]);
            try {
                await waitFor(async function () {
                    var n1 = hexToInt(await rpc("miner1", "eth_blockNumber", []));
                    var n2 = hexToInt(await rpc("miner2", "eth_blockNumber", []));
                    return n1 >= target && n2 >= target;
                }, 120000, "the fork to be resolved");
            } finally {
                await rpc("miner1", "miner_stop", []);
            }
            receipt = await waitFor(function () { return rpc("miner2", "eth_getTransactionReceipt", [flow.tx]); }, 30000, "the settled receipt");
        }

        flow.receipt = receipt;
        flow.block = await rpc("miner1", "eth_getBlockByHash", [receipt.blockHash, false]);
        flow.blockNumber = hexToInt(flow.block.number);
        flow.winner = flow.block.miner.toLowerCase() == address_miner1.toLowerCase() ? 1 : 2;
        entry.done("Miner " + flow.winner + " won" + (flow.powSeconds ? " after " + flow.powSeconds + " s" : "")
            + (flow.fork ? " (after a short fork)" : "") + " and found block #" + flow.blockNumber
            + " - nonce " + flow.block.nonce + ", difficulty " + hexToInt(flow.block.difficulty).toLocaleString());
    });
}

/* Step 4: the new block travels over the peer-to-peer network to Miner 2 */
function chain_communication() {
    return run_step(4, "Winning block sent to the other miner", async function (entry) {
        var W = flow.winner, L = 3 - W;
        await waitFor(function () { return rpc("miner" + L, "eth_getBlockByHash", [flow.block.hash, false]); }, 30000, "Miner " + L + " to receive the block");
        entry.done("Miner " + L + " received block #" + flow.blockNumber + " (" + short(flow.block.hash) + ") from Miner " + W);
    });
}

/* Step 5: Miner 2 checks the proof of work and runs the transactions, then accepts the block */
function chain_verification() {
    return run_step(5, "The other miner verifies the block", async function (entry) {
        var L = 3 - flow.winner;
        var canon = await waitFor(async function () {
            var b = await rpc("miner" + L, "eth_getBlockByNumber", ["0x" + flow.blockNumber.toString(16), false]);
            return b && b.hash == flow.block.hash ? b : null;
        }, 30000, "Miner " + L + " to accept the block");
        var r = await rpc("miner" + L, "eth_getTransactionReceipt", [flow.tx]);
        entry.done("Miner " + L + " checked the nonce/mix hash (" + short(canon.mixHash) + ") and accepted block #" + flow.blockNumber
            + "; your transaction " + (r && r.status == "0x1" ? "executed successfully" : "FAILED") + " (" + hexToInt(r.gasUsed).toLocaleString() + " gas)");
    });
}

/* Step 6: every node now has the block; balances and the fee are read back from the chain */
function chain_broadcast() {
    return run_step(6, "Block reaches every node", async function (entry) {
        var have = [];
        for (var node of ["alice", "bob", "robot"]) {
            await waitFor(function () { return rpc(node, "eth_getBlockByHash", [flow.block.hash, false]); }, 30000, NODE_NAMES[node] + " to get the block");
            have.push(NODE_NAMES[node].replace("the ", ""));
        }
        var tx = await rpc("miner1", "eth_getTransactionByHash", [flow.tx]);
        var fee = roundNumber(web3.fromWei(web3.toBigNumber(tx.gasPrice).times(hexToInt(flow.receipt.gasUsed)), "ether").toNumber(), 6);
        if (flow.winner == 1) fee_miner1 = fee; else fee_miner2 = fee;
        refresh_chain_state();
        entry.done("Block #" + flow.blockNumber + " is on " + have.join(", ") + " and both miners. Miner " + flow.winner + " earned the 2 ETH block reward + " + fee + " ETH fee");
    });
}

/* ===== DASHBOARD UI AND ANIMATION =====
   One generic animation for all transactions:
   - who:    the sending node ("alice", "bob" or "robot")
   - slot:   which block position on the chains is used (1, or 2 when a
             confirmation follows a request without resetting the picture)
   - winner: the miner that really mined the block (1 or 2), known after step 3 */

var miner1_pow, miner2_pow;     /* hashing text animations */
var has_open_request = false;   /* a mined cleaning request that is not Done yet */
var anim = { state: "idle", who: null, kind: null, slot: 1, lastKind: null, used: false };
var fee_miner1 = "N/A", fee_miner2 = "N/A";

var STEP_BUTTONS = ["#transaction_queue", "#block_preperation", "#pow", "#solution_communication", "#solution_verification", "#broadcast_block"];
var KIND_BUTTONS = { alice: "#btn_request_alice", bob: "#btn_request_bob", confirmation: "#btn_confirmation" };

/* Positions (vw) */
var NODE_POS   = { alice: {top: 17, left: 17}, bob: {top: 17, left: 81.5}, robot: {top: 19.6, left: 43.85} };
var MINER_BLOCK = { 1: {1: 33.6, 2: 36.3}, 2: {1: 72, 2: 74.7} };         /* block image left, per miner, per slot */
var MINER_TX    = { 1: {1: 34.68, 2: 37.4}, 2: {1: 73.08, 2: 75.8} };     /* transaction image left in that block */
var MINER_SPOT  = { 1: 34, 2: 72.4 };                                     /* where a miner's solution starts / checkmarks gather */
var SOLUTION_TARGETS = function (W) { return [
    {top: 16,    left: 13.9},    /* Alice */
    {top: 14.5,  left: 44.34},   /* Robot */
    {top: 15.4,  left: 85.9},    /* Bob */
    {top: 40.35, left: W == 1 ? 68 : 29.6}  /* the other miner */
]; };
var CHAIN_TARGETS = {   /* where the new block lands on each node's chain, per slot */
    alice: {1: [17.1, 18.17], 2: [19.85, 20.95]},
    bob:   {1: [89.25, 90.36], 2: [92, 93.1]},
    robot: {1: [51.1, 52.2], 2: [53.75, 54.82]},
    miner1:{1: [33.6, 34.7], 2: [36.3, 37.4]},
    miner2:{1: [72, 73.1], 2: [74.61, 75.7]}
};

var ANIMATED = [
    "#request_execution_label", "#request_progress_container", "#request_execution_label_done",
    "#transaction_alice1", "#transaction_alice2", "#transaction_bob1", "#transaction_bob2", "#transaction_robot1", "#transaction_robot2",
    "#miner1bcb1", "#miner2bcb1", "#miner1bcb2", "#miner2bcb2", "#miner1_pow", "#miner2_pow",
    "#miner1_powsolution1", "#miner1_powsolution2", "#miner1_powsolution3", "#miner1_powsolution4",
    "#miner2_powsolution1", "#miner2_powsolution2", "#miner2_powsolution3", "#miner2_powsolution4",
    "#alice_pow_verification", "#bob_pow_verification", "#robot_pow_verification", "#miner1_pow_verification", "#miner2_pow_verification",
    "#b4alice1", "#transaction4alice1", "#b4bob1", "#transaction4bob1", "#b4robot1", "#transaction4robot1",
    "#b4alice2", "#transaction4alice2", "#b4bob2", "#transaction4bob2", "#b4robot2", "#transaction4robot2",
    "#b4miner1_1", "#transaction4miner1_1", "#b4miner1_2", "#transaction4miner1_2",
    "#b4miner2_1", "#transaction4miner2_1", "#b4miner2_2", "#transaction4miner2_2"
];

function vw(n) { return n + "vw"; }

/* BEGIN OF SCRIPT */

$(document).ready(function(){
    output_accounts();
    set_speed();
    reset_picture();
    refresh_chain_state();
    window.setInterval(refresh_chain_state, 2000);
    window.setInterval(function () { balance_accounts(); update_kind_buttons(); }, 100);
    finish_leftovers();

    $("#btn_request_alice").click(function () { choose("alice"); });
    $("#btn_request_bob").click(function () { choose("bob"); });
    $("#btn_confirmation").click(function () { choose("confirmation"); });

    $("#transaction_queue").click(transactionqueue);
    $("#block_preperation").click(blockpreperation);
    $("#pow").click(pow);
    $("#solution_communication").click(solutioncommunication);
    $("#solution_verification").click(solutionverification);
    $("#broadcast_block").click(broadcastblock);
    $("#payment_dashboard").click(function () { window.location.href = "index.html"; });
});

/* FUNCTIONS */

function set_speed(){
    /* One fixed speed: slow enough to follow each movement, quick enough to keep the demo moving */
    queue_time = 5000;
    fader_time = 500;
}

function cost_output(){
    $("#robot_payment").text("Request Price: " + robot_payment + " Ether");
    $("#transaction_fee1").text("Transaction Fee: " + (fee_miner1 === "N/A" ? "N/A" : fee_miner1 + " Ether"));
    $("#transaction_fee2").text("Transaction Fee: " + (fee_miner2 === "N/A" ? "N/A" : fee_miner2 + " Ether"));
}

function output_accounts(){
    $("#alice_address").text(address_alice);
    $("#bob_address").text(address_bob);
    $("#robot_address").text(address_robot);
    $("#miner1_address").text(address_miner1);
    $("#miner2_address").text(address_miner2);
}

function balance_accounts(){
    $("#alice_balance").text(balance_alice + " Ether");
    $("#bob_balance").text(balance_bob + " Ether");
    $("#robot_balance").text(balance_robot + " Ether");
    $("#miner1_balance").text(balance_miner1 + " Ether");
    $("#miner2_balance").text(balance_miner2 + " Ether");
}

function roundNumber(number, decimals) {
    return parseFloat(new Number(number + '').toFixed(parseInt(decimals)));
}

function hash() {
    var text = "", possible = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    for (var i = 0; i < 40; i++) text += possible.charAt(Math.floor(Math.random() * possible.length));
    return text;
}

/* Put every animated picture back in its start position, hidden */
function reset_picture() {
    clearInterval(miner1_pow); clearInterval(miner2_pow);
    ANIMATED.forEach(function (id) { $(id).stop(true, true).removeAttr("style").hide(); });
    $("#request_progress").stop(true, true).css("width", "1%");
    STEP_BUTTONS.forEach(function (id) { $(id).hide().prop("disabled", false); });
}

/* --- Transaction choice buttons --- */

/* If the page was reloaded or left in the middle of a flow, its transaction may still be waiting
   in the miners' pools. Mine it now, so it does not end up in the next transaction's block. */
async function finish_leftovers() {
    try {
        var pending = hexToInt((await rpc("miner1", "txpool_status", [])).pending)
                    + hexToInt((await rpc("miner2", "txpool_status", [])).pending);
        if (!pending) return;
        anim.state = "running";
        var hint = $("#chain_log_empty"), text = hint.html();
        hint.text("Finishing a transaction left over from an interrupted run (the page was reloaded or left mid-way)...");
        await rpc("miner1", "miner_start", [1]);
        try {
            await waitFor(async function () {
                var a = hexToInt((await rpc("miner1", "txpool_status", [])).pending);
                var b = hexToInt((await rpc("miner2", "txpool_status", [])).pending);
                return a + b == 0;
            }, 120000, "the leftover transaction to be mined");
        } finally {
            await rpc("miner1", "miner_stop", []);
        }
        hint.html(text);
        refresh_chain_state();
    } catch (e) {
        console.error(e);
    } finally {
        anim.state = "idle";
    }
}

function update_kind_buttons() {
    var running = anim.state == "running";
    $("#btn_request_alice").prop("disabled", running);
    $("#btn_request_bob").prop("disabled", running);
    /* Leaving the page mid-flow would stop the script halfway (miners left mining, steps never finished) */
    $("#payment_dashboard").prop("disabled", running)
        .attr("title", running ? "Available again when this transaction has finished" : "");
    $("#btn_confirmation").prop("disabled", running || !has_open_request)
        .attr("title", has_open_request ? "Confirm the oldest open cleaning request" : "Needs a cleaning request on the chain that is not confirmed yet");
    Object.keys(KIND_BUTTONS).forEach(function (k) { $(KIND_BUTTONS[k]).toggleClass("selected", anim.kind == k); });
}

function choose(kind) {
    if (anim.state == "running") return;
    if (kind == "confirmation" && !has_open_request) return;
    /* A confirmation right after a request continues the same picture (second block slot); anything else starts fresh */
    var continueSlot = anim.used && kind == "confirmation" && anim.lastKind != "confirmation" && anim.slot == 1;
    if (anim.used && !continueSlot) { reset_picture(); anim.used = false; }
    anim.kind = kind;
    anim.who = (kind == "confirmation") ? "robot" : kind;
    anim.slot = continueSlot ? 2 : 1;
    log_reset();
    $("#chain_log").addClass("active");
    STEP_BUTTONS.forEach(function (id) { $(id).hide().prop("disabled", false); });
    $("#transaction_queue").show();
    update_kind_buttons();
    auto_run();
}

/* Run the six steps one after another without extra clicks. Each step function only marks the
   next step as ready once its animation AND the real blockchain event are done, so the picture
   always follows what is actually happening on the network. */
function auto_run() {
    var started = false;
    var timer = setInterval(function () {
        if ($("#chain_log_list .log-step.failed").length || (started && anim.state == "idle")) {
            clearInterval(timer);
            return;
        }
        for (var i = 0; i < STEP_BUTTONS.length; i++) {
            var el = $(STEP_BUTTONS[i])[0];
            if (el.style.display != "none" && !el.disabled) {
                started = true;
                setTimeout(function (e) { if (e.style.display != "none" && !e.disabled) e.click(); }, 600, el);
                break;
            }
        }
    }, 700);
}

function finish_flow() {
    anim.state = "idle";
    anim.used = true;
    anim.lastKind = anim.kind;
    anim.kind = null;
    refresh_chain_state();
    update_kind_buttons();
}

/* Step 1: Queueing of the transaction (the sending node signs and broadcasts it) */
function transactionqueue(){
    if (!anim.kind) return;
    log_reset();
    chain_step = Promise.resolve();
    try {
        chain_queue(anim.kind);
    } catch (e) {
        alert(anim.kind == "confirmation"
            ? "There is no open cleaning request to confirm. Send a cleaning request from Alice or Bob first."
            : "Could not send the transaction: " + e.message);
        return;
    }
    anim.state = "running";
    update_kind_buttons();
    $("#transaction_queue").prop("disabled", true);
    $("#request_execution_label_done").fadeOut(fader_time);

    var p = NODE_POS[anim.who];
    [1, 2].forEach(function (m) {
        $("#transaction_" + anim.who + m).fadeIn(fader_time).animate({height: "3vw", top: vw(p.top), left: vw(p.left)}, queue_time);
    });
    setTimeout(function(){ reveal_after_chain("#block_preperation"); }, queue_time);
}

/* Step 2: both miners put the transaction into their candidate block */
function blockpreperation(){
    chain_block_preparation();
    $("#block_preperation").prop("disabled", true);
    [1, 2].forEach(function (m) {
        $("#miner" + m + "bcb" + anim.slot).fadeIn(fader_time);
        $("#transaction_" + anim.who + m).animate({height: "1.4vw", top: "44.64vw", left: vw(MINER_TX[m][anim.slot])}, queue_time);
    });
    setTimeout(function(){ reveal_after_chain("#pow"); }, queue_time);
}

/* Step 3: both miners hash; the real winner shows its solution */
function pow(){
    chain_pow();
    $("#pow").prop("disabled", true);
    miner1_pow = setInterval(function() { $("#miner1_pow").fadeIn(fader_time).text(hash()); }, 100);
    miner2_pow = setInterval(function() { $("#miner2_pow").fadeIn(fader_time).text(hash()); }, 100);
    setTimeout(function(){
        chain_step.then(function () {
            var W = flow.winner;
            clearInterval(W == 1 ? miner1_pow : miner2_pow);
            $("#miner" + W + "_pow").fadeOut(1000);
            for (var i = 1; i <= 4; i++) {
                $("#miner" + W + "_powsolution" + i).stop(true, true).removeAttr("style")
                    .css({top: "39.6vw", left: vw(MINER_SPOT[W]), height: "3vw"}).fadeIn(fader_time);
            }
            $("#solution_communication").show();
        }, function () { anim.state = "idle"; });
    }, queue_time);
}

/* Step 4: the winner sends its block (with the proof of work) to every node */
function solutioncommunication(){
    chain_communication();
    $("#solution_communication").prop("disabled", true);
    var W = flow.winner;
    SOLUTION_TARGETS(W).forEach(function (t, i) {
        $("#miner" + W + "_powsolution" + (i + 1)).animate({height: "1.9vw", top: vw(t.top), left: vw(t.left)}, queue_time).fadeOut(fader_time);
    });
    setTimeout(function(){ reveal_after_chain("#solution_verification"); }, queue_time);
}

/* Step 5: the other nodes check the proof of work; the losing miner drops its own candidate */
function solutionverification(){
    chain_verification();
    $("#solution_verification").prop("disabled", true);
    var W = flow.winner, L = 3 - W;
    clearInterval(L == 1 ? miner1_pow : miner2_pow);
    $("#miner" + L + "_pow").fadeOut(fader_time);
    $("#miner" + L + "bcb" + anim.slot).fadeOut(fader_time);
    $("#transaction_" + anim.who + L).fadeOut(fader_time);
    ["#alice_pow_verification", "#bob_pow_verification", "#robot_pow_verification", "#miner" + L + "_pow_verification"].forEach(function (id) {
        $(id).stop(true, true).removeAttr("style").hide()
            .fadeIn(fader_time).animate({height: "3vw", top: "39.6vw", left: vw(MINER_SPOT[W])}, queue_time);
    });
    setTimeout(function(){ reveal_after_chain("#broadcast_block"); }, queue_time);
}

/* Step 6: the block is added to every node's chain */
function broadcastblock(){
    chain_broadcast();
    $("#broadcast_block").prop("disabled", true);
    var W = flow.winner, L = 3 - W, s = anim.slot;
    ["#alice_pow_verification", "#bob_pow_verification", "#robot_pow_verification", "#miner1_pow_verification", "#miner2_pow_verification"]
        .forEach(function (id) { $(id).fadeOut(fader_time); });

    /* The new block travels from the winner's chain to everyone else's */
    var from = { b: MINER_BLOCK[W][s], t: MINER_TX[W][s] };
    ["alice", "bob", "robot", "miner" + L].forEach(function (node) {
        var blockId = node.indexOf("miner") == 0 ? "#b4" + node + "_" + s : "#b4" + node + s;
        var txId = node.indexOf("miner") == 0 ? "#transaction4" + node + "_" + s : "#transaction4" + node + s;
        var to = CHAIN_TARGETS[node][s];
        var isMiner = node.indexOf("miner") == 0;   /* the miners' chains sit lower on the page */
        $(blockId).stop(true, true).removeAttr("style").css({top: "44.4vw", left: vw(from.b), height: "1.9vw"}).hide()
            .fadeIn(fader_time).animate({height: "1.9vw", top: isMiner ? "44.4vw" : "24.85vw", left: vw(to[0])}, queue_time);
        $(txId).stop(true, true).removeAttr("style").css({top: "44.69vw", left: vw(from.t), height: "1.4vw"}).hide()
            .fadeIn(fader_time).animate({height: "1.4vw", top: isMiner ? "44.65vw" : "25.08vw", left: vw(to[1])}, queue_time);
    });

    chain_step.then(function () {
        if (anim.kind != "confirmation") {
            /* The robot starts the paid cleaning job */
            setTimeout(function(){
                $("#request_execution_label").fadeIn(fader_time);
                $("#request_progress_container").fadeIn(fader_time);
                $("#request_progress").css("width", "1%").animate({width: "100%"}, queue_time);
            }, queue_time * 1.1);
            setTimeout(function(){
                $("#request_execution_label").fadeOut(fader_time);
                $("#request_progress_container").fadeOut(fader_time);
                $("#request_execution_label_done").fadeIn(fader_time * 2);
                finish_flow();
            }, queue_time * 2.1);
        } else {
            setTimeout(finish_flow, queue_time);
        }
    }, function () { anim.state = "idle"; });
}
