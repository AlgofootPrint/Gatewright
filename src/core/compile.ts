// Policy -> TapeOut TAP-02 netlist.
//
// Pipeline: truth table -> (AST | minimised SOP | minimised POS) -> structurally hashed
// AND-inverter graph -> 2-input NAND netlist. Every candidate is simulated against the full
// truth table and the cheapest correct one wins. Cheaper netlist = fewer NAND transistors to buy.
//
// TAP-02 encoding (matches the X Layer processor's eval()):
//   NAND record = 0x00 | a:u24 | b:u24 (big-endian). Wire 0 = const 0, wire 1 = const 1,
//   wires 2..1+nIn = inputs, each NAND appends one wire. Outputs = the last nOut wires, in order.
//   eval(id, bytes) packs bits LSB-first: bit i = (byte[i >> 3] >> (i & 7)) & 1.

import { type Expr, type Policy, truthTable } from './policy'

export interface Gate { a: number; b: number }
export interface Netlist { nIn: number; nOut: number; gates: Gate[] }
export interface Implicant { mask: number; bits: number } // mask: which vars are fixed; bits: their values

export interface Candidate { strategy: Strategy; netlist: Netlist }
export type Strategy = 'direct' | 'sum-of-products' | 'product-of-sums' | 'mixed'

export interface CompileResult {
  netlist: Netlist
  hex: `0x${string}`
  strategy: Strategy
  candidates: { strategy: Strategy; gates: number }[]
  textbookGates: number
  table: number[]
  vectorsChecked: number
  depth: number
  levels: number[] // level per gate
  sop: Implicant[][] | null // minimised cover per output (null when skipped)
}

export const QM_MAX_INPUTS = 10

// ---------- AND-inverter graph with structural hashing ----------
// literal = node * 2 + complemented. node 0 is constant false, so lit 0 = false, lit 1 = true.
class Aig {
  readonly fanin: [number, number][] = [] // per node; inputs and const have [-1,-1]
  private readonly hash = new Map<string, number>()
  constructor(readonly nIn: number) {
    for (let i = 0; i <= nIn; i++) this.fanin.push([-1, -1])
  }
  input(i: number) { return (i + 1) * 2 }
  isAnd(node: number) { return node > this.nIn }
  and(a: number, b: number): number {
    if (a === 0 || b === 0) return 0
    if (a === 1) return b
    if (b === 1) return a
    if (a === b) return a
    if ((a ^ 1) === b) return 0
    if (a > b) [a, b] = [b, a]
    const key = a + ',' + b
    const hit = this.hash.get(key)
    if (hit !== undefined) return hit * 2
    const node = this.fanin.length
    this.fanin.push([a, b])
    this.hash.set(key, node)
    return node * 2
  }
  or(a: number, b: number) { return this.and(a ^ 1, b ^ 1) ^ 1 }
  xor(a: number, b: number) {
    // 4-NAND form: m = !(a&b);  a^b = !( !(a&m) & !(b&m) )
    const m = this.and(a, b) ^ 1
    return this.and(this.and(a, m) ^ 1, this.and(b, m) ^ 1) ^ 1
  }
  andAll(lits: number[]): number {
    if (!lits.length) return 1
    let layer = lits.slice()
    while (layer.length > 1) {
      const next: number[] = []
      for (let i = 0; i < layer.length; i += 2) next.push(i + 1 < layer.length ? this.and(layer[i], layer[i + 1]) : layer[i])
      layer = next
    }
    return layer[0]
  }
  orAll(lits: number[]): number {
    return this.andAll(lits.map((l) => l ^ 1)) ^ 1
  }
  fromExpr(e: Expr): number {
    switch (e.k) {
      case 'var': return this.input(e.i)
      case 'const': return e.v
      case 'not': return this.fromExpr(e.a) ^ 1
      case 'and': return this.and(this.fromExpr(e.a), this.fromExpr(e.b))
      case 'or': return this.or(this.fromExpr(e.a), this.fromExpr(e.b))
      case 'xor': return this.xor(this.fromExpr(e.a), this.fromExpr(e.b))
    }
  }
  fromCover(cover: Implicant[]): number {
    const terms = cover.map((imp) => {
      const lits: number[] = []
      for (let i = 0; i < this.nIn; i++) {
        if ((imp.mask >> i) & 1) lits.push(this.input(i) ^ (((imp.bits >> i) & 1) ? 0 : 1))
      }
      return this.andAll(lits)
    })
    return this.orAll(terms)
  }

  /** Map to a 2-input NAND netlist whose last outs.length wires are the outputs, in order. */
  toNetlist(outs: number[]): Netlist {
    const nIn = this.nIn
    const gates: Gate[] = []
    const wireOfLit = new Map<number, number>()
    const emit = (a: number, b: number) => { gates.push({ a, b }); return 2 + nIn + gates.length - 1 }

    // Count how often each AND node is referenced by other AND nodes (reachable from outputs).
    const refs = new Map<number, number>()
    const seen = new Set<number>()
    const visit = (node: number) => {
      if (seen.has(node) || !this.isAnd(node)) return
      seen.add(node)
      for (const l of this.fanin[node]) { const n = l >> 1; refs.set(n, (refs.get(n) ?? 0) + 1); visit(n) }
    }
    outs.forEach((l) => visit(l >> 1))
    const outUse = new Map<number, number>()
    outs.forEach((l) => outUse.set(l >> 1, (outUse.get(l >> 1) ?? 0) + 1))
    // A complemented AND root used by exactly one output and nothing else can be its own tail gate.
    const deferred = new Set<number>()
    outs.forEach((l) => {
      const n = l >> 1
      if ((l & 1) && this.isAnd(n) && !refs.get(n) && outUse.get(n) === 1) deferred.add(n)
    })

    const wire = (lit: number): number => {
      if (lit === 0) return 0
      if (lit === 1) return 1
      const hit = wireOfLit.get(lit)
      if (hit !== undefined) return hit
      const node = lit >> 1
      let w: number
      if (!this.isAnd(node)) {
        const iw = 1 + node // input i (node i+1) sits on wire 2+i
        w = lit & 1 ? emit(iw, iw) : iw
      } else if (lit & 1) {
        const [a, b] = this.fanin[node]
        w = emit(wire(a), wire(b)) // NAND(a, b) = !(a & b)
      } else {
        const nw = wire(lit ^ 1)
        w = emit(nw, nw)
      }
      wireOfLit.set(lit, w)
      return w
    }

    // Body: every wire a tail gate needs. Tail gate is NAND(w, w) with w = wire(!out), except deferred roots.
    const tailArgs: [number, number][] = outs.map((l) => {
      const n = l >> 1
      if (deferred.has(n)) {
        const [a, b] = this.fanin[n]
        return [wire(a), wire(b)]
      }
      const w = wire(l ^ 1)
      return [w, w]
    })
    tailArgs.forEach(([a, b]) => emit(a, b))
    return { nIn, nOut: outs.length, gates }
  }
}

// ---------- Quine-McCluskey with essential + greedy cover ----------
export function minimise(nIn: number, on: number[], dc: number[] = []): Implicant[] {
  const full = (1 << nIn) - 1
  if (!on.length) return []
  if (on.length + dc.length === 1 << nIn) return [{ mask: 0, bits: 0 }]
  let current = new Map<string, Implicant>()
  for (const m of [...on, ...dc]) current.set(full + ':' + m, { mask: full, bits: m })
  const primes: Implicant[] = []
  while (current.size) {
    const next = new Map<string, Implicant>()
    const used = new Set<string>()
    const byMask = new Map<number, Implicant[]>()
    for (const imp of current.values()) {
      const arr = byMask.get(imp.mask) ?? []
      arr.push(imp)
      byMask.set(imp.mask, arr)
    }
    for (const group of byMask.values()) {
      const set = new Set(group.map((g) => g.bits))
      for (const imp of group) {
        for (let v = 0; v < nIn; v++) {
          const bit = 1 << v
          if (!(imp.mask & bit) || (imp.bits & bit)) continue
          const partner = imp.bits | bit
          if (!set.has(partner)) continue
          const merged = { mask: imp.mask & ~bit, bits: imp.bits & ~bit }
          next.set(merged.mask + ':' + merged.bits, merged)
          used.add(imp.mask + ':' + imp.bits)
          used.add(imp.mask + ':' + partner)
        }
      }
    }
    for (const [k, imp] of current) if (!used.has(k)) primes.push(imp)
    current = next
  }
  const covers = (imp: Implicant, m: number) => (m & imp.mask) === imp.bits
  const remaining = new Set(on)
  const chosen: Implicant[] = []
  // essential primes
  for (const m of on) {
    const hits = primes.filter((p) => covers(p, m))
    if (hits.length === 1 && !chosen.includes(hits[0])) chosen.push(hits[0])
  }
  for (const p of chosen) for (const m of [...remaining]) if (covers(p, m)) remaining.delete(m)
  // greedy: most new minterms, then fewest literals
  const lits = (p: Implicant) => popcount(p.mask)
  while (remaining.size) {
    let best: Implicant | null = null
    let bestGain = -1
    for (const p of primes) {
      if (chosen.includes(p)) continue
      let gain = 0
      for (const m of remaining) if (covers(p, m)) gain++
      if (gain > bestGain || (gain === bestGain && best && lits(p) < lits(best))) { best = p; bestGain = gain }
    }
    if (!best || bestGain <= 0) break
    chosen.push(best)
    for (const m of [...remaining]) if (covers(best, m)) remaining.delete(m)
  }
  return chosen
}

function popcount(x: number) { let c = 0; while (x) { x &= x - 1; c++ } return c }

// ---------- simulation / encoding ----------
export function simulate(net: Netlist, x: number): number {
  const w = new Uint8Array(2 + net.nIn + net.gates.length)
  w[1] = 1
  for (let i = 0; i < net.nIn; i++) w[2 + i] = (x >> i) & 1
  let k = 2 + net.nIn
  for (const g of net.gates) w[k++] = 1 - (w[g.a] & w[g.b])
  let y = 0
  for (let j = 0; j < net.nOut; j++) y |= w[k - net.nOut + j] << j
  return y
}

export function encode(net: Netlist): `0x${string}` {
  const u24 = (v: number) => v.toString(16).padStart(6, '0')
  return ('0x' + net.gates.map((g) => '00' + u24(g.a) + u24(g.b)).join('')) as `0x${string}`
}

export function decode(hex: string, nIn: number, nOut: number): Netlist {
  const h = hex.replace(/^0x/, '')
  if (h.length % 14) throw new Error('Netlist length is not a multiple of 7 bytes')
  const gates: Gate[] = []
  for (let o = 0; o < h.length; o += 14) {
    if (h.slice(o, o + 2) !== '00') throw new Error(`Record ${o / 14} is not a NAND`)
    gates.push({ a: parseInt(h.slice(o + 2, o + 8), 16), b: parseInt(h.slice(o + 8, o + 14), 16) })
  }
  return { nIn, nOut, gates }
}

/** Pack an input vector the way eval() expects: bit i -> byte[i>>3] bit (i&7). */
export function packInput(x: number, nIn: number): `0x${string}` {
  const bytes = Math.max(1, Math.ceil(nIn / 8))
  let s = '0x'
  for (let b = 0; b < bytes; b++) s += ((x >> (8 * b)) & 0xff).toString(16).padStart(2, '0')
  return s as `0x${string}`
}

export function unpackOutput(hex: string, nOut: number): number {
  const h = hex.replace(/^0x/, '')
  let y = 0
  for (let j = 0; j < nOut; j++) {
    const byte = parseInt(h.slice(2 * (j >> 3), 2 * (j >> 3) + 2) || '0', 16)
    y |= ((byte >> (j & 7)) & 1) << j
  }
  return y
}

export function gateLevels(net: Netlist): number[] {
  const level = new Array<number>(2 + net.nIn + net.gates.length).fill(0)
  net.gates.forEach((g, i) => { level[2 + net.nIn + i] = 1 + Math.max(level[g.a], level[g.b]) })
  return level.slice(2 + net.nIn)
}

/** Gate count of the classic one-operator-at-a-time NAND mapping (NOT 1, AND 2, OR 3, XOR 4, +1 per output). */
export function textbookCost(p: Policy): number {
  const cost = (e: Expr): number => {
    switch (e.k) {
      case 'var': case 'const': return 0
      case 'not': return 1 + cost(e.a)
      case 'and': return 2 + cost(e.a) + cost(e.b)
      case 'or': return 3 + cost(e.a) + cost(e.b)
      case 'xor': return 4 + cost(e.a) + cost(e.b)
    }
  }
  return p.outputs.reduce((s, o) => s + cost(o.expr) + 1, 0)
}

function verify(net: Netlist, table: number[]): boolean {
  for (let x = 0; x < table.length; x++) if (simulate(net, x) !== table[x]) return false
  return true
}

export function compile(p: Policy): CompileResult {
  const nIn = p.inputs.length
  const table = truthTable(p)
  const mask = (j: number) => table.map((y, x) => ((y >> j) & 1 ? x : -1)).filter((x) => x >= 0)
  const offMask = (j: number) => table.map((y, x) => ((y >> j) & 1 ? -1 : x)).filter((x) => x >= 0)

  const cands: Candidate[] = []
  const build = (strategy: Strategy, pick: (g: Aig, j: number) => number) => {
    const g = new Aig(nIn)
    const outs = p.outputs.map((_, j) => pick(g, j))
    cands.push({ strategy, netlist: g.toNetlist(outs) })
  }
  build('direct', (g, j) => g.fromExpr(p.outputs[j].expr))

  let sop: Implicant[][] | null = null
  if (nIn <= QM_MAX_INPUTS) {
    sop = p.outputs.map((_, j) => minimise(nIn, mask(j)))
    const pos = p.outputs.map((_, j) => minimise(nIn, offMask(j)))
    build('sum-of-products', (g, j) => g.fromCover(sop![j]))
    build('product-of-sums', (g, j) => g.fromCover(pos[j]) ^ 1)
    // mixed: per output, the form that is cheapest on its own
    const solo = (f: (g: Aig) => number) => { const g = new Aig(nIn); return g.toNetlist([f(g)]).gates.length }
    const choice = p.outputs.map((o, j) => {
      const opts = [
        { c: solo((g) => g.fromExpr(o.expr)), f: (g: Aig) => g.fromExpr(o.expr) },
        { c: solo((g) => g.fromCover(sop![j])), f: (g: Aig) => g.fromCover(sop![j]) },
        { c: solo((g) => g.fromCover(pos[j]) ^ 1), f: (g: Aig) => g.fromCover(pos[j]) ^ 1 },
      ]
      return opts.sort((a, b) => a.c - b.c)[0].f
    })
    build('mixed', (g, j) => choice[j](g))
  }

  const valid = cands.filter((c) => verify(c.netlist, table))
  if (!valid.length) throw new Error('Internal compiler error: no candidate matched the truth table')
  const order: Strategy[] = ['direct', 'sum-of-products', 'product-of-sums', 'mixed']
  const best = valid.slice().sort((a, b) => a.netlist.gates.length - b.netlist.gates.length || order.indexOf(a.strategy) - order.indexOf(b.strategy))[0]
  const levels = gateLevels(best.netlist)
  return {
    netlist: best.netlist,
    hex: encode(best.netlist),
    strategy: best.strategy,
    candidates: cands.map((c) => ({ strategy: c.strategy, gates: c.netlist.gates.length })),
    textbookGates: textbookCost(p),
    table,
    vectorsChecked: table.length,
    depth: levels.length ? Math.max(...levels) : 0,
    levels,
    sop,
  }
}
