var web3 = null; 
var contract = null;

function getTransactionMessage() {
	var seconds = parseInt($("input.newJob").val());
	var price = web3.fromWei(robotEmployee.pricePerMinute() * seconds);
	document.getElementById("transactionCost").innerHTML = "The transaction you are going to send will consume " + price + " Ether.";
}

function getBalance(account) {
	return web3.fromWei(web3.eth.getBalance(account), "ether");
}

function getPricePerMinute() {
	return web3.fromWei(contract.pricePerMinute(), "ether").toNumber();
}

function newJob(seconds) {
	var price = seconds * (contract.pricePerMinute().toNumber() / 60.0);
	var account = users[currentUser].address;
	var password = users[currentUser].password;

	web3.personal.unlockAccount(account, password);

	var tx = contract.newJob(seconds, {value: price, from: account, gas: 300000});
	mineTransaction(tx);
	return tx;
}

/* The private network's miners only mine on demand: ask Miner 1 to mine until tx is in a block. */
function minerRpc(method, params) {
	return fetch("http://127.0.0.1:" + nodes.miner1, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: method, params: params || [] })
	}).then(function (r) { return r.json(); }).then(function (j) { return j.result; });
}

/* If the page is left while Miner 1 is mining a request, stop it so it does not keep mining */
window.addEventListener("pagehide", function () {
	fetch("http://127.0.0.1:" + nodes.miner1, {
		method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "miner_stop", params: [] })
	}).catch(function () {});
});

function mineTransaction(tx) {
	if (!nodes) return;
	minerRpc("miner_start", [1]).then(function poll() {
		return minerRpc("eth_getTransactionReceipt", [tx]).then(function (receipt) {
			if (receipt) return minerRpc("miner_stop", []);
			return new Promise(function (r) { setTimeout(r, 300); }).then(poll);
		});
	}).catch(function (e) { console.error("Mining failed", e); minerRpc("miner_stop", []); });
}

function getRequests(amount) {
	var result = [];
	var total = contract.getTotalNumberOfRequests().toNumber()

	var limit;
	if (total <= amount) {
		limit = 0;
	}
	else {
		limit = total - amount;
	}

	for (var i = total - 1; i >= limit; i--) {
		var request = contract.getRequestById(i);
		request.push(i);
		result.push(request);
	}

	return result;
}

function initializeBlockchain() {
	web3 = new Web3(new Web3.providers.HttpProvider("http://127.0.0.1:8545"));
	contract = web3.eth.contract(contractABI).at(contractAddress.toLowerCase());

	var event = contract.NewJob();
	event.watch(function(error, result){
	  if (!error) {
	    updateTable();
	  }
	});

	event = contract.StatusChange();
	event.watch(function(error, result){
	  if (!error) {
	    updateTable();
	  }
	});
}