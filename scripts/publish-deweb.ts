// `npm run publish:deweb -- --circuit <id> [--cpu 12] [--yes]`
// Stores the single-file Gatewright build (dist-deweb/index.html) on X Layer DeWEB, inside the ERC-6551
// container of a circuit you own, so the app is served from chain at https://<id>-2-<cpu>.tapekit.org/.
import { readFileSync } from 'node:fs'
import { formatEther, parseAbi } from 'viem'
import { planSitePublish, executeSitePublish } from '@taperelay/client'
import { publicClient, signer, stopUnlessConfirmed } from './env'
import { FACTORY } from '../src/core/chain'

const OPENER = '0x536add8f30f03b69f6fbf29d425a816a0dc50106' // circuit container (ERC-6551) opener on X Layer
const SITE_REGISTRY = '0xd6efb7adcc9c83dc4924ad56f6a8e4e969b9adb6' // DeWEB SiteRegistry on X Layer
const abi = parseAbi([
  'function cpuAt(uint256) view returns (address)', 'function ownerOf(uint256) view returns (address)',
  'function accountOf(address, uint256) view returns (address)', 'function isDeployed(address, uint256) view returns (bool)',
  'function FEE() view returns (uint256)', 'function open(address, uint256) payable',
])
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined }
const id = BigInt(arg('--circuit') ?? process.env.TAPEOUT_CIRCUIT_ID ?? NaN)
const cpuIndex = Number(arg('--cpu') ?? process.env.TAPEOUT_CPU_INDEX ?? 12)
const { account, wallet } = signer()
const cpu = await publicClient.readContract({ address: FACTORY, abi, functionName: 'cpuAt', args: [BigInt(cpuIndex)] })
const owner = await publicClient.readContract({ address: cpu, abi, functionName: 'ownerOf', args: [id] })
if (owner.toLowerCase() !== account.address.toLowerCase()) { console.error(`Circuit #${id} is owned by ${owner}, not ${account.address}.`); process.exit(1) }

const bytes = new Uint8Array(readFileSync('dist-deweb/index.html'))
const files = [{ path: 'index.html', contentType: 'text/html', bytes }]
const container = await publicClient.readContract({ address: OPENER, abi, functionName: 'accountOf', args: [cpu, id] })
const opened = await publicClient.readContract({ address: OPENER, abi, functionName: 'isDeployed', args: [cpu, id] })
const openFee = opened ? 0n : await publicClient.readContract({ address: OPENER, abi, functionName: 'FEE' })
const chain = {
  call: async ({ to, data }: { to: `0x${string}`; data: `0x${string}` }) => (await publicClient.call({ to, data })).data ?? '0x',
  async send({ to, data }: { to: `0x${string}`; data: `0x${string}` }) {
    const hash = await wallet.sendTransaction({ to, data })
    const r = await publicClient.waitForTransactionReceipt({ hash })
    if (r.status !== 'success') throw new Error(`site tx reverted: ${hash}`)
  },
}
const plan = await planSitePublish({ chain, registry: SITE_REGISTRY, container, files, fallback: 'index.html' } as never) as { txs: number; files: { reason: string }[] }
stopUnlessConfirmed([
  `Container ${container} of circuit #${id} on CPU ${cpuIndex} (${opened ? 'open' : `open() costs ${formatEther(openFee)} OKB`})`,
  `index.html ${(bytes.length / 1024).toFixed(1)} KB: ${plan.files[0]?.reason}, ${plan.txs} transaction(s) to SiteRegistry`,
])
if (!opened) {
  const { request } = await publicClient.simulateContract({ account, address: OPENER, abi, functionName: 'open', args: [cpu, id], value: openFee })
  await publicClient.waitForTransactionReceipt({ hash: await wallet.writeContract(request) })
}
await executeSitePublish({ chain, plan, files, onStep: ({ done, total }: { done: number; total: number }) => process.stdout.write(`\r  writing ${done}/${total}`) } as never)
console.log(`\n\nLive on DeWEB: https://${id}-2-${cpuIndex}.tapekit.org/`)
