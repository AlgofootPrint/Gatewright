import { describe, expect, it } from 'vitest'
import { parsePolicy, truthTable, PolicySyntaxError, type Expr } from '../src/core/policy'
import { compile, simulate, encode, decode, packInput, unpackOutput, minimise } from '../src/core/compile'
import { TEMPLATES } from '../src/core/templates'

describe('policy language', () => {
  it('parses inputs, outputs, notes and precedence', () => {
    const p = parsePolicy('input a "first"\ninput b\ninput c\noutput y = a or b and not c "rule"')
    expect(p.inputs.map((i) => i.name)).toEqual(['a', 'b', 'c'])
    expect(p.inputs[0].note).toBe('first')
    expect(p.outputs[0].note).toBe('rule')
    // a | (b & !c)
    expect(truthTable(p)).toEqual([0, 1, 1, 1, 0, 1, 0, 1])
  })
  it('accepts symbolic operators and comments', () => {
    const p = parsePolicy('# c\ninput a\ninput b // two\noutput y = !(a && b) ^ 1')
    expect(truthTable(p)).toEqual([0, 0, 0, 1])
  })
  it('reports unknown facts with a line number', () => {
    try {
      parsePolicy('input a\noutput y = a and b')
      throw new Error('should fail')
    } catch (e) {
      expect(e).toBeInstanceOf(PolicySyntaxError)
      expect((e as PolicySyntaxError).detail.line).toBe(2)
      expect((e as PolicySyntaxError).detail.message).toMatch(/Unknown fact "b"/)
    }
  })
  it('rejects malformed rules', () => {
    expect(() => parsePolicy('input a\noutput y = (a')).toThrow(/parenthesis/)
    expect(() => parsePolicy('input a\ninput a\noutput y = a')).toThrow(/twice/)
    expect(() => parsePolicy('input a\noutput y =')).toThrow(/empty/)
    expect(() => parsePolicy('input a')).toThrow(/output/)
  })
})

describe('compiler', () => {
  it('compiles every template to a netlist that matches its truth table', () => {
    for (const t of TEMPLATES) {
      const p = parsePolicy(t.text)
      const r = compile(p)
      const table = truthTable(p)
      for (let x = 0; x < table.length; x++) expect(simulate(r.netlist, x)).toBe(table[x])
      expect(r.netlist.gates.length).toBeLessThanOrEqual(r.textbookGates)
    }
  })

  it('xor costs the optimal 4 NAND gates', () => {
    const r = compile(parsePolicy('input a\ninput b\noutput y = a xor b'))
    expect(r.netlist.gates.length).toBe(4)
  })

  it('a single NAND rule compiles to one gate', () => {
    const r = compile(parsePolicy('input a\ninput b\noutput y = not (a and b)'))
    expect(r.netlist.gates.length).toBe(1)
    expect(r.hex).toBe('0x00000002000003')
  })

  it('handles constant and pass-through outputs in the right wire order', () => {
    const p = parsePolicy('input a\ninput b\noutput t = true\noutput f = false\noutput pa = a\noutput nb = not b')
    const r = compile(p)
    const table = truthTable(p)
    for (let x = 0; x < 4; x++) expect(simulate(r.netlist, x)).toBe(table[x])
  })

  it('survives 400 random policies (fuzz) with exact truth-table equivalence', () => {
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
    const gen = (depth: number, nIn: number): string => {
      if (depth === 0 || rnd(4) === 0) return rnd(10) === 0 ? (rnd(2) ? 'true' : 'false') : 'v' + rnd(nIn)
      const op = rnd(4)
      if (op === 0) return `not (${gen(depth - 1, nIn)})`
      return `(${gen(depth - 1, nIn)}) ${['and', 'or', 'xor'][op - 1]} (${gen(depth - 1, nIn)})`
    }
    for (let k = 0; k < 400; k++) {
      const nIn = 1 + rnd(7)
      const nOut = 1 + rnd(3)
      let src = ''
      for (let i = 0; i < nIn; i++) src += `input v${i}\n`
      for (let j = 0; j < nOut; j++) src += `output o${j} = ${gen(4, nIn)}\n`
      const p = parsePolicy(src)
      const r = compile(p)
      const table = truthTable(p)
      for (let x = 0; x < table.length; x++) expect(simulate(r.netlist, x), src).toBe(table[x])
      const round = decode(r.hex, r.netlist.nIn, r.netlist.nOut)
      expect(round.gates).toEqual(r.netlist.gates)
    }
  })
})

describe('TAP-02 encoding', () => {
  it('round-trips and packs eval() vectors LSB-first', () => {
    const net = { nIn: 2, nOut: 1, gates: [{ a: 2, b: 3 }] }
    expect(encode(net)).toBe('0x00000002000003')
    expect(packInput(0b101, 3)).toBe('0x05')
    expect(packInput(0x1ff, 9)).toBe('0xff01')
    expect(unpackOutput('0x05', 3)).toBe(5)
    expect(unpackOutput('0x', 1)).toBe(0)
  })
  it('agrees with an independently written TAP-02 reference netlist', () => {
    // 4-NAND XOR written by hand in raw TAP-02: m=NAND(a,b); y=NAND(NAND(a,m), NAND(b,m))
    const hex = '0x' + ['000002000003', '000002000004', '000003000004', '000005000006'].map((r) => '00' + r).join('')
    const net = decode(hex, 2, 1)
    expect([0, 1, 2, 3].map((x) => simulate(net, x))).toEqual([0, 1, 1, 0])
  })
})

describe('minimiser', () => {
  it('finds the 2-of-3 majority cover', () => {
    const cover = minimise(3, [3, 5, 6, 7])
    expect(cover.length).toBe(3)
    expect(cover.every((c) => popcount(c.mask) === 2)).toBe(true)
  })
  it('handles tautology and contradiction', () => {
    expect(minimise(2, [])).toEqual([])
    expect(minimise(2, [0, 1, 2, 3])).toEqual([{ mask: 0, bits: 0 }])
  })
})

function popcount(x: number) { let c = 0; while (x) { x &= x - 1; c++ } return c }
export type { Expr }

import { decompile } from '../src/core/decompile'
import { encodeShare, decodeShare } from '../src/core/exporters'
describe('decompile & share', () => {
  it('decompiles a truth table into a policy that recompiles to the same table', () => {
    for (const t of TEMPLATES) {
      const p = parsePolicy(t.text)
      const table = truthTable(p)
      const back = parsePolicy(decompile(p.inputs.length, p.outputs.length, table))
      expect(truthTable(back)).toEqual(table)
    }
  })
  it('round-trips share links including unicode', () => {
    const s = 'input a "café ✓"\noutput y = a'
    expect(decodeShare(encodeShare(s))).toBe(s)
  })
})
