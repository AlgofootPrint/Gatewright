import type { Policy } from './policy'

export interface Target { processor: string; circuitId: string; cpuIndex: number }

export function solidityGuard(p: Policy, t: Target, gates: number): string {
  const bytes = Math.max(1, Math.ceil(p.inputs.length / 8))
  const pack = p.inputs.map((inp, i) => `(f.${inp.name} ? uint256(1) << ${i} : 0)`).join('\n            | ')
  const enc = Array.from({ length: bytes }, (_, b) => `uint8(x >> ${8 * b})`).join(', ')
  const rets = p.outputs.map((o) => `bool ${o.name}`).join(', ')
  const outs = p.outputs.map((o, j) => `        ${o.name} = (y >> ${j}) & 1 == 1;${o.note ? ' // ' + o.note : ''}`).join('\n')
  const fields = p.inputs.map((i) => `        bool ${i.name};${i.note ? ' // ' + i.note : ''}`).join('\n')
  const rules = p.outputs.map((o) => `///   ${o.name} = ${o.source}`).join('\n')
  return `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface ITapeOutProcessor {
    function eval(uint256 id, bytes calldata input) external view returns (bytes memory);
}

/// @notice Policy compiled by Gatewright to ${gates} NAND gates, taped out on TapeOut CPU #${t.cpuIndex} (X Layer).
/// The rule lives in the circuit, not in this contract: anyone can re-check it with eval().
${rules}
contract PolicyGuard {
    ITapeOutProcessor public constant PROCESSOR = ITapeOutProcessor(${t.processor});
    uint256 public constant CIRCUIT_ID = ${t.circuitId};

    struct Facts {
${fields}
    }

    function check(Facts calldata f) public view returns (${rets}) {
        uint256 x = ${pack};
        bytes memory out = PROCESSOR.eval(CIRCUIT_ID, abi.encodePacked(${enc}));
        uint8 y = out.length > 0 ? uint8(out[0]) : 0;
${outs}
    }
}
`
}

export function viemSnippet(p: Policy, t: Target): string {
  const args = p.inputs.map((i) => `${i.name}: boolean`).join(', ')
  const bits = p.inputs.map((i, k) => `(f.${i.name} ? ${1 << k} : 0)`).join(' | ')
  const bytes = Math.max(1, Math.ceil(p.inputs.length / 8))
  const decode = p.outputs.map((o, j) => `    ${o.name}: ((y >> ${j}) & 1) === 1,`).join('\n')
  return `import { createPublicClient, http, parseAbi, toHex } from 'viem'
import { xLayer } from 'viem/chains'

const client = createPublicClient({ chain: xLayer, transport: http() })
const abi = parseAbi(['function eval(uint256 id, bytes input) view returns (bytes)'])

export async function decide(f: { ${args} }) {
  const x = ${bits}
  const input = toHex(x, { size: ${bytes} }) // eval() reads bits LSB-first per byte
  const out = await client.readContract({
    address: '${t.processor}', abi, functionName: 'eval',
    args: [${t.circuitId}n, ${bytes > 1 ? 'reverseBytes(input)' : 'input'}],
  })
  const y = parseInt(out.slice(2, 4) || '0', 16)
  return {
${decode}
  }
}${bytes > 1 ? `\n\nconst reverseBytes = (h: \`0x\${string}\`) => ('0x' + h.slice(2).match(/../g)!.reverse().join('')) as \`0x\${string}\`` : ''}
`
}

// Share links: the policy travels in the URL fragment (never sent to any server).
export function encodeShare(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  bytes.forEach((b) => { bin += String.fromCharCode(b) })
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function decodeShare(s: string): string {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}
