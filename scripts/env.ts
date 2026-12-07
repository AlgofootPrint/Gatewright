// Shared by the CLI scripts. Reads .env if present (no dependency), connects to X Layer.
import { existsSync, readFileSync } from 'node:fs'
import { createPublicClient, createWalletClient, http, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { xLayer } from 'viem/chains'

if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}

export const rpc = process.env.XLAYER_RPC_URL || 'https://rpc.xlayer.tech'
export const publicClient = createPublicClient({ chain: xLayer, transport: http(rpc) })

export function signer() {
  const key = process.env.DEPLOYER_PRIVATE_KEY
  if (!/^0x[0-9a-fA-F]{64}$/.test(key ?? '')) {
    console.error('Set DEPLOYER_PRIVATE_KEY in .env (the wallet that signs and pays). See .env.example.')
    process.exit(1)
  }
  const account = privateKeyToAccount(key as Hex)
  return { account, wallet: createWalletClient({ account, chain: xLayer, transport: http(rpc) }) }
}

export const confirmed = process.argv.includes('--yes')
export function stopUnlessConfirmed(lines: string[]) {
  console.log(lines.map((l) => '  ' + l).join('\n'))
  if (!confirmed) {
    console.log('\nDry run: nothing was sent. Re-run with --yes to sign and pay on X Layer mainnet.')
    process.exit(0)
  }
}
