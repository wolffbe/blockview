// Deploys the Robot and Socket contracts to the private PoW network and writes
// the addresses, ABIs and node RPC ports into ui/data.json.
// Usage: node --stack-size=65500 deploy-contracts.js   (needs `npm i solc@0.4.24` next to it)
const fs = require('fs');
const path = require('path');
const solc = require('solc');

const repo = path.resolve(__dirname, '..');
const NODES = { alice: 8545, bob: 8546, robot: 8547, miner1: 8548, miner2: 8549 };
let id = 1;
async function rpc(port, method, params = []) {
  const r = await fetch('http://127.0.0.1:' + port, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: id++, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(method + ': ' + JSON.stringify(j.error));
  return j.result;
}
async function receipt(port, tx) {
  for (let i = 0; i < 240; i++) {
    const r = await rpc(port, 'eth_getTransactionReceipt', [tx]);
    if (r) return r;
    await new Promise(s => setTimeout(s, 500));
  }
  throw new Error('no receipt for ' + tx);
}

(async () => {
  const dataPath = path.join(repo, 'ui/data.json');
  const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
  const owner = data.users[data.contract_owner];

  const sources = {
    'Robot.sol': fs.readFileSync(path.join(repo, 'contracts/Robot.sol'), 'utf8'),
    'Socket.sol': fs.readFileSync(path.join(repo, 'contracts/Socket.sol'), 'utf8'),
  };
  const out = solc.compile({ sources }, 1);
  const errs = (out.errors || []).filter(e => / Error: /.test(e));
  if (errs.length) throw new Error(errs.join('\n'));

  await rpc(NODES.miner1, 'miner_start', [1]);
  try {
    async function deploy(key) {
      const c = out.contracts[key];
      const tx = await rpc(NODES.robot, 'personal_sendTransaction',
        [{ from: owner.address, data: '0x' + c.bytecode, gas: '0x2DC6C0' }, owner.password]);
      const r = await receipt(NODES.robot, tx);
      console.log('deployed', key, r.contractAddress, 'in block', parseInt(r.blockNumber, 16));
      return { address: r.contractAddress, abi: JSON.parse(c.interface) };
    }
    const robot = await deploy('Robot.sol:RobotContract');
    const sock = await deploy('Socket.sol:SocketContract');

    data.contract_address = robot.address;
    data.contract_ABI = robot.abi;
    data.socket_contract_address = sock.address;
    data.socket_contract_ABI = sock.abi;
    data.rpc_port = NODES.alice;
    data.nodes = NODES;
    data.miners = {
      miner1: '0x00cD52E220ce8A128D10301bd94F807EB8304a1D',
      miner2: '0x00282725878D093D4fAeE98e211fff589ba7de53',
    };
    const json = JSON.stringify(data, null, 2) + '\n';
    fs.writeFileSync(dataPath, json);
    console.log('wrote ui/data.json');
  } finally {
    await rpc(NODES.miner1, 'miner_stop');
  }
})().catch(e => { console.error(e.message); process.exit(1); });
