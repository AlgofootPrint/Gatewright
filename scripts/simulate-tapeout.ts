// `npm run simulate:tapeout -- [policy file] [--cpu 12]`
// Free, read-only rehearsal of a mainnet tape-out. It runs the real TapeOut processor's tapeout() through
// eth_call on X Layer with two state overrides: a throwaway sender gets OKB, and the NAND transistor
// contract is replaced by a stub that answers every call with 1 (so transistor accounting is NOT tested).
// The processor's own netlist parsing, validation and ID assignment run unchanged. Nothing is signed or sent.
import { readFileSync } from 'node:fs'
import { decodeFunctionResult, encodeFunctionData, parseEther, type Address, type Hex } from 'viem'
import { publicClient } from './env'
import { abi, cpuInfo } from '../src/core/chain'
import { compile } from '../src/core/compile'
import { parsePolicy } from '../src/core/policy'
import { TEMPLATES } from '../src/core/templates'

const fileArg = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : null
const cpuArg = process.argv.indexOf('--cpu')
const cpuIndex = cpuArg > 0 ? Number(process.argv[cpuArg + 1]) : 12
const sources = fileArg ? [{ id: fileArg, text: readFileSync(fileArg, 'utf8') }] : TEMPLATES.map((t) => ({ id: t.id, text: t.text }))
const from: Address = '0x000000000000000000000000000000000000dEaD'
const STUB: Hex = ('0x7f' + '1'.padStart(64, '0') + '600052' + '60206000f3') as Hex // return uint256(1) for any call

const cpu = await cpuInfo(cpuIndex)
console.log(`Rehearsing on CPU #${cpuIndex} "${cpu.name}" ${cpu.address} at block ${await publicClient.getBlockNumber()}`)
const rehearse = async (hex: Hex, nIn: number, nOut: number) => {
  const { data } = await publicClient.call({
    account: from, to: cpu.address, value: cpu.tapeoutFee,
    data: encodeFunctionData({ abi, functionName: 'tapeout', args: [hex, nIn, nOut] }),
    stateOverride: [{ address: from, balance: parseEther('1') }, { address: cpu.transistors, code: STUB }],
  })
  return decodeFunctionResult({ abi, functionName: 'tapeout', data: data! })
}

// Control: a malformed netlist must be rejected, or the rehearsal proves nothing.
try {
  await rehearse('0x07000002000003', 2, 1)
  console.log('  ! control: a non-NAND opcode was accepted, so acceptance is weak evidence on this CPU')
} catch {
  console.log('  ✓ control       malformed netlist (opcode 0x07) is rejected by the processor')
}

let failed = 0
for (const s of sources) {
  const p = parsePolicy(s.text)
  const r = compile(p)
  try {
    const id = await rehearse(r.hex, p.inputs.length, p.outputs.length)
    console.log(`  ✓ ${s.id.padEnd(13)} ${String(r.netlist.gates.length).padStart(3)} NAND  accepted by the live processor → would become circuit #${id}`)
  } catch (e) {
    failed++
    console.log(`  ✗ ${s.id.padEnd(13)} reverted: ${(e as { shortMessage?: string }).shortMessage ?? (e as Error).message}`)
  }
}
process.exit(failed ? 1 : 0)
