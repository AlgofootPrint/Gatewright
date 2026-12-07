// `npm run tapeout -- policies/treasury.gw [--cpu 12] [--yes]`
// Compiles a policy file, buys the NAND transistors it needs, calls tapeout() on a TapeOut CPU on
// X Layer mainnet, then re-reads the live circuit with eval() for every input. Dry run unless --yes.
import { readFileSync } from 'node:fs'
import { formatEther, parseEventLogs } from 'viem'
import { publicClient, signer, stopUnlessConfirmed } from './env'
import { abi, cpuInfo, tapeoutCost, FACTORY, EXPLORER } from '../src/core/chain'
import { compile, packInput, unpackOutput } from '../src/core/compile'
import { parsePolicy } from '../src/core/policy'

const file = process.argv[2]
if (!file || file.startsWith('--')) { console.error('Usage: npm run tapeout -- <policy file> [--cpu N] [--yes]'); process.exit(1) }
const cpuArg = process.argv.indexOf('--cpu')
const cpuIndex = cpuArg > 0 ? Number(process.argv[cpuArg + 1]) : Number(process.env.TAPEOUT_CPU_INDEX ?? 12)

const policy = parsePolicy(readFileSync(file, 'utf8'))
const r = compile(policy)
console.log(`${file}: ${policy.inputs.length} facts -> ${policy.outputs.length} verdicts`)
console.log(`Compiled to ${r.netlist.gates.length} NAND gates (${r.strategy}; textbook ${r.textbookGates}), depth ${r.depth}, verified ${r.vectorsChecked}/${r.vectorsChecked}`)

const cpu = await cpuInfo(cpuIndex)
const { account, wallet } = signer()
const have = await publicClient.readContract({ address: cpu.transistors, abi, functionName: 'balanceOf', args: [account.address, cpu.nandId] })
const cost = tapeoutCost(cpu, r.netlist.gates.length, have)
const balance = await publicClient.getBalance({ address: account.address })
stopUnlessConfirmed([
  `\nTapeOut CPU #${cpuIndex} "${cpu.name}" ${cpu.address} (factory ${FACTORY})`,
  `Signer ${account.address}, balance ${formatEther(balance)} OKB, holds ${have} NAND`,
  cost.need ? `Mint ${cost.need} NAND: ${formatEther(cost.mint)} OKB` : 'NAND transistors: already held',
  `Tape-out fee: ${formatEther(cpu.tapeoutFee)} OKB`,
  `Total: ${formatEther(cost.total)} OKB + gas`,
])

if (cost.need) {
  const { request } = await publicClient.simulateContract({ account, address: cpu.transistors, abi, functionName: 'mint', args: [cpu.nandId, cost.need], value: cost.mint })
  const hash = await wallet.writeContract(request)
  await publicClient.waitForTransactionReceipt({ hash })
  console.log(`  minted ${cost.need} NAND  ${EXPLORER}/tx/${hash}`)
}
const { request } = await publicClient.simulateContract({ account, address: cpu.address, abi, functionName: 'tapeout', args: [r.hex, policy.inputs.length, policy.outputs.length], value: cpu.tapeoutFee })
const hash = await wallet.writeContract(request)
const receipt = await publicClient.waitForTransactionReceipt({ hash })
if (receipt.status !== 'success') throw new Error(`tapeout reverted: ${hash}`)
const id = (parseEventLogs({ abi, logs: receipt.logs, eventName: 'TapedOut' })[0]?.args as { circuitId: bigint }).circuitId
console.log(`  taped out circuit #${id}  ${EXPLORER}/tx/${hash}`)

let ok = 0
for (let x = 0; x < r.table.length; x++) {
  const out = await publicClient.readContract({ address: cpu.address, abi, functionName: 'eval', args: [id, packInput(x, policy.inputs.length)] })
  if (unpackOutput(out, policy.outputs.length) === r.table[x]) ok++
}
console.log(`\nLive eval() matches the policy on ${ok}/${r.table.length} inputs.`)
console.log(`Processor ${cpu.address}\nCircuit ID ${id}\nTapeOut name ${id}.2.${cpuIndex}.tape`)
process.exit(ok === r.table.length ? 0 : 1)
