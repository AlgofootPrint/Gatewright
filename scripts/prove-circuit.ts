// `npm run prove -- <policy file> <circuitId> [--cpu 12]`
// Read-only: checks a taped-out circuit against a policy by calling eval() for every input.
import { readFileSync } from 'node:fs'
import { publicClient } from './env'
import { abi, cpuInfo, EXPLORER } from '../src/core/chain'
import { compile, packInput, unpackOutput } from '../src/core/compile'
import { parsePolicy } from '../src/core/policy'

const [file, idRaw] = process.argv.slice(2)
const cpuArg = process.argv.indexOf('--cpu')
const cpuIndex = cpuArg > 0 ? Number(process.argv[cpuArg + 1]) : 12
const policy = parsePolicy(readFileSync(file, 'utf8'))
const r = compile(policy)
const cpu = await cpuInfo(cpuIndex)
const id = BigInt(idRaw)
const [nIn, nOut, nState, gates] = await publicClient.readContract({ address: cpu.address, abi, functionName: 'circuitInfo', args: [id] })
const owner = await publicClient.readContract({ address: cpu.address, abi, functionName: 'ownerOf', args: [id] })
console.log(`Circuit #${id} on CPU #${cpuIndex} (${cpu.address}): ${nIn} in, ${nOut} out, ${nState} latches, ${gates} gates, owner ${owner}`)
let ok = 0
const bad: number[] = []
for (let x = 0; x < r.table.length; x++) {
  let out: `0x${string}` | undefined
  for (let attempt = 0; attempt < 4 && out === undefined; attempt++) {
    try { out = await publicClient.readContract({ address: cpu.address, abi, functionName: 'eval', args: [id, packInput(x, policy.inputs.length)] }) }
    catch { await new Promise((res) => setTimeout(res, 400 * (attempt + 1))) }
  }
  if (out === undefined) throw new Error(`eval failed for input ${x}`)
  if (unpackOutput(out, policy.outputs.length) === r.table[x]) ok++; else bad.push(x)
}
console.log(`Compiled netlist: ${r.netlist.gates.length} gates. Live eval() matches the policy on ${ok}/${r.table.length} inputs${bad.length ? ` (differs at ${bad.slice(0, 8).join(', ')})` : ''}.`)
console.log(`${EXPLORER}/address/${cpu.address}`)
process.exit(bad.length ? 1 : 0)
