// `npm run verify:live` — read-only proof that Gatewright's chain layer works against X Layer mainnet:
// reads the TapeOut factory, a CPU's fees, a live circuit's truth table via eval(), and decompiles it.
// Usage: npm run verify:live -- [cpuIndex=12] [circuitId=1]
import { parseAbi } from 'viem'
import { publicClient } from './env'
import { FACTORY } from '../src/core/chain'
import { packInput, unpackOutput } from '../src/core/compile'
import { decompile } from '../src/core/decompile'
import { parsePolicy, truthTable } from '../src/core/policy'

const abi = parseAbi([
  'function cpuCount() view returns (uint256)', 'function cpuAt(uint256) view returns (address)',
  'function name() view returns (string)', 'function TAPEOUT_FEE() view returns (uint256)',
  'function nextId() view returns (uint256)', 'function eval(uint256 id, bytes input) view returns (bytes)',
  'function circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)',
  'function ownerOf(uint256) view returns (address)',
])
const [cpuIdx = '12', idRaw = '1'] = process.argv.slice(2)
const read = (address: `0x${string}`, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address, abi, functionName: functionName as never, args: args as never }) as Promise<any>

const block = await publicClient.getBlockNumber()
const count = await read(FACTORY, 'cpuCount')
const cpu = await read(FACTORY, 'cpuAt', [BigInt(cpuIdx)])
console.log(`X Layer block ${block}; TapeOut factory ${FACTORY} has ${count} CPUs`)
console.log(`CPU #${cpuIdx} "${await read(cpu, 'name')}" at ${cpu}; tape-out fee ${await read(cpu, 'TAPEOUT_FEE')} wei; next circuit id ${await read(cpu, 'nextId')}`)
const id = BigInt(idRaw)
const [nIn, nOut, nState, gates] = await read(cpu, 'circuitInfo', [id])
console.log(`Circuit #${id}: ${nIn} in, ${nOut} out, ${nState} latches, ${gates} gates, owner ${await read(cpu, 'ownerOf', [id])}`)
if (nState > 0) { console.log('Circuit has latches; eval() does not run stateful circuits.'); process.exit(0) }
const rows: number[] = []
for (let x = 0; x < 1 << nIn; x++) rows.push(unpackOutput(await read(cpu, 'eval', [id, packInput(x, nIn)]), nOut))
const text = decompile(nIn, nOut, rows, `circuit #${id} on CPU ${cpuIdx}`)
console.log('\n' + text)
const back = truthTable(parsePolicy(text))
const ok = back.every((y, x) => y === rows[x])
console.log(`Decompiled policy re-evaluates to the on-chain truth table on ${rows.length}/${rows.length} inputs: ${ok ? 'PASS' : 'FAIL'}`)
process.exit(ok ? 0 : 1)
