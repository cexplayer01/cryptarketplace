#!/bin/bash
# Dust-rail loop proof: deposit -> issue, transfer in situ, redeem -> burn.
set -e
export PATH="$HOME/.foundry/bin:$PATH"
RPC=${RPC:-http://127.0.0.1:8545}
TOKEN=0x5FbDB2315678afecb367f032d93F642f64180aa3
# Fail loud, not fake: if the token is not deployed on the chain $RPC
# points at, say so and stop. (Without this check, every cast call below
# errors, the balances print empty, and the script still chirps
# "LOOP CLOSED" — a success-shaped lie. Found the hard way, 2026-12-04.)
if [ "$(cast code $TOKEN --rpc-url $RPC)" = "0x" ]; then
  echo "ERROR: no token contract at $TOKEN on $RPC — start anvil and run the deploy steps in README.md first." >&2
  exit 1
fi
# Anvil's public throwaway dev keys (prototype only -- NOT custody keys)
OWNER_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
A_KEY=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
B_KEY=0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a
A=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
B=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
bal() { cast call $TOKEN "balanceOf(address)(uint256)" $1 --rpc-url $RPC; }
sup() { cast call $TOKEN "totalSupply()(uint256)" --rpc-url $RPC; }

echo "== TOKEN =="
echo "contract: $TOKEN"
echo "name: $(cast call $TOKEN 'name()(string)' --rpc-url $RPC)  symbol: $(cast call $TOKEN 'symbol()(string)' --rpc-url $RPC)"

echo; echo "== DEPOSIT: counter A logs 1 oz silver round, serial AG-0001 -> issue 1000 DUST to A =="
cast send $TOKEN "mint(address,uint256)" $A 1000000000000000000000 --private-key $OWNER_KEY --rpc-url $RPC > /dev/null
echo "A balance: $(bal $A) | total supply: $(sup)"

echo; echo "== TRANSFER IN SITU: A sells the round to B (metal never moves) -> 1000 DUST A->B =="
cast send $TOKEN "transfer(address,uint256)" $B 1000000000000000000000 --private-key $A_KEY --rpc-url $RPC > /dev/null
echo "A balance: $(bal $A) | B balance: $(bal $B) | total supply: $(sup)"

echo; echo "== SIGNAL DUST: B sends 1 wei of DUST (0.000000000000000001) back to A as a pure information marker =="
cast send $TOKEN "transfer(address,uint256)" $A 1 --private-key $B_KEY --rpc-url $RPC > /dev/null
echo "A balance: $(bal $A) | B balance: $(bal $B)"

echo; echo "== REDEEM: B burns the claim and walks out with the metal =="
cast send $TOKEN "burn(uint256)" 999999999999999999999 --private-key $B_KEY --rpc-url $RPC > /dev/null
echo "B balance: $(bal $B) | total supply: $(sup)"
echo; echo "LOOP CLOSED: supply returns to dust (the 1-wei marker remains with A)."
