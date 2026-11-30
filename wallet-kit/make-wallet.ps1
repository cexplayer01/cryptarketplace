# Make a brand-new DUST wallet on THIS machine. Nothing is sent anywhere.
$cast = Get-Command cast -ErrorAction SilentlyContinue
if (-not $cast) { Write-Host "Install Foundry first: https://getfoundry.sh"; exit 1 }
$out = (cmd /c "cast wallet new 2>nul") -join ' '
$addr = [regex]::Match($out, '0x[0-9a-fA-F]{40}').Value
$key  = [regex]::Match($out, '0x[0-9a-fA-F]{64}').Value
$file = "$HOME\dust-wallet-key.txt"
"address: $addr`r`nprivate key: $key" | Set-Content $file
Write-Host "Your wallet address (share this to receive DUST): $addr"
Write-Host "Your private key was saved to: $file"
Write-Host "Back that file up like cash. Anyone with it owns the wallet. Never share it."
