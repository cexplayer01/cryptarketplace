// Cryptarketplace counter app — deployment config (chain 76141, Besu on the VPS).
// rpcUrl here points at the VM-side end of the SSH tunnel documented in
// infra/BESU.md (ssh -L 18545:127.0.0.1:8545). The Besu RPC itself is
// bound to the box's localhost only and is never exposed publicly; a
// browser that should use this app must run where the tunnel lands.
window.CM_CONFIG = {
  rpcUrl: "http://127.0.0.1:18545",
  registry: "0x959922bE3CAee4b8Cd9a407cc3ac1C251C2007B1",
  token: "0x68B1D87F95878fE05B998F19b66F4baba5De1aed"
};
