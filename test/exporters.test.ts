import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { parsePolicy } from '../src/core/policy'
import { compile } from '../src/core/compile'
import { TEMPLATES } from '../src/core/templates'
import { solidityGuard, viemSnippet } from '../src/core/exporters'

const require = createRequire(import.meta.url)
const solc = require('solc')
const target = { processor: '0x10Af08Dc3A03076D6E58054392c357bA22873C24', circuitId: '11', cpuIndex: 12 }

describe('exports', () => {
  it('every template produces a Solidity guard that compiles with solc 0.8.24', () => {
    for (const t of TEMPLATES) {
      const p = parsePolicy(t.text)
      const src = solidityGuard(p, target, compile(p).netlist.gates.length)
      const out = JSON.parse(solc.compile(JSON.stringify({
        language: 'Solidity', sources: { 'Guard.sol': { content: src } },
        settings: { outputSelection: { '*': { '*': ['abi'] } } },
      })))
      const errors = (out.errors ?? []).filter((e: { severity: string }) => e.severity === 'error')
      expect(errors, errors.map((e: { formattedMessage: string }) => e.formattedMessage).join('\n')).toEqual([])
      const fn = out.contracts['Guard.sol'].PolicyGuard.abi.find((x: { name: string }) => x.name === 'check')
      expect(fn.outputs.map((o: { name: string }) => o.name)).toEqual(p.outputs.map((o) => o.name))
    }
  })
  it('packs facts LSB-first in the guard and handles >8 inputs with two bytes', () => {
    const src = 'input a\ninput b\ninput c\ninput d\ninput e\ninput f\ninput g\ninput h\ninput i\noutput y = a and i'
    const p = parsePolicy(src)
    const sol = solidityGuard(p, target, 3)
    expect(sol).toContain('(f.i ? uint256(1) << 8 : 0)')
    expect(sol).toContain('abi.encodePacked(uint8(x >> 0), uint8(x >> 8))')
    expect(viemSnippet(p, target)).toContain('reverseBytes')
  })
})
