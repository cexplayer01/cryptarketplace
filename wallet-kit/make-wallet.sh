#!/bin/bash
# Make a brand-new DUST wallet on THIS machine. Nothing is sent anywhere.
set -e
command -v cast >/dev/null || { echo "Install Foundry first: https://getfoundry.sh"; exit 1; }
OUT="$(cast wallet new 2>/dev/null)"
ADDR="$(echo "$OUT" | awk '{print $1}')"
KEY="$(echo "$OUT" | awk '{print $2}')"
FILE="$HOME/dust-wallet-key.txt"
printf 'address: %s\nprivate key: %s\n' "$ADDR" "$KEY" > "$FILE"
chmod 600 "$FILE"
echo "Your wallet address (share this to receive DUST): $ADDR"
echo "Your private key was saved to: $FILE"
echo "Back that file up like cash. Anyone with it owns the wallet. Never share it."
