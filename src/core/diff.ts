// Change review: compares two versions of a policy by behaviour, not wording.
// Facts are matched by name across versions; a fact missing from one version is simply ignored by it.
import type { Expr, Policy } from './policy'
import { minimise, QM_MAX_INPUTS, compile } from './compile'

export interface OutputDiff {
  name: string
  status: 'same' | 'changed' | 'added' | 'removed'
  newlyYes: number[] // rows where the old version said NO and the new one says YES
  newlyNo: number[]
  yesWhen: string[] | null // minimised description of newlyYes (null if too many facts to minimise)
  noWhen: string[] | null
}
export interface PolicyDiff {
  facts: string[]
  addedFacts: string[]
  removedFacts: string[]
  cases: number
  outputs: OutputDiff[]
  changedCases: number // rows where any shared verdict differs
  gatesBefore: number
  gatesAfter: number
}

export const DIFF_MAX_FACTS = 12

function evalMapped(e: Expr, x: number, map: number[]): number {
  switch (e.k) {
    case 'var': return (x >> map[e.i]) & 1
    case 'const': return e.v
    case 'not': return 1 - evalMapped(e.a, x, map)
    case 'and': return evalMapped(e.a, x, map) & evalMapped(e.b, x, map)
    case 'or': return evalMapped(e.a, x, map) | evalMapped(e.b, x, map)
    case 'xor': return evalMapped(e.a, x, map) ^ evalMapped(e.b, x, map)
  }
}

export function describe(facts: string[], rows: number[]): string[] | null {
  if (!rows.length) return []
  if (facts.length > QM_MAX_INPUTS) return null
  return minimise(facts.length, rows).map((imp) => {
    const lits: string[] = []
    facts.forEach((f, i) => { if ((imp.mask >> i) & 1) lits.push(((imp.bits >> i) & 1 ? '' : 'not ') + f) })
    return lits.length ? lits.join(' and ') : 'always'
  })
}

export function diffPolicies(before: Policy, after: Policy): PolicyDiff {
  const facts: string[] = []
  for (const p of [before, after]) for (const i of p.inputs) if (!facts.includes(i.name)) facts.push(i.name)
  if (facts.length > DIFF_MAX_FACTS) throw new Error(`The two versions use ${facts.length} different facts together; change review supports up to ${DIFF_MAX_FACTS}.`)
  const mapB = before.inputs.map((i) => facts.indexOf(i.name))
  const mapA = after.inputs.map((i) => facts.indexOf(i.name))
  const cases = 1 << facts.length
  const names: string[] = []
  for (const p of [before, after]) for (const o of p.outputs) if (!names.includes(o.name)) names.push(o.name)
  const changedRows = new Set<number>()
  const outputs: OutputDiff[] = names.map((name) => {
    const ob = before.outputs.find((o) => o.name === name)
    const oa = after.outputs.find((o) => o.name === name)
    if (!ob || !oa) return { name, status: ob ? 'removed' : 'added', newlyYes: [], newlyNo: [], yesWhen: [], noWhen: [] }
    const newlyYes: number[] = []
    const newlyNo: number[] = []
    for (let x = 0; x < cases; x++) {
      const b = evalMapped(ob.expr, x, mapB), a = evalMapped(oa.expr, x, mapA)
      if (a && !b) newlyYes.push(x)
      if (b && !a) newlyNo.push(x)
      if (a !== b) changedRows.add(x)
    }
    return {
      name, status: newlyYes.length || newlyNo.length ? 'changed' : 'same', newlyYes, newlyNo,
      yesWhen: describe(facts, newlyYes), noWhen: describe(facts, newlyNo),
    }
  })
  return {
    facts,
    addedFacts: after.inputs.map((i) => i.name).filter((n) => !before.inputs.some((i) => i.name === n)),
    removedFacts: before.inputs.map((i) => i.name).filter((n) => !after.inputs.some((i) => i.name === n)),
    cases, outputs, changedCases: changedRows.size,
    gatesBefore: compile(before).netlist.gates.length,
    gatesAfter: compile(after).netlist.gates.length,
  }
}

export function reportMarkdown(d: PolicyDiff, before: string, after: string): string {
  const lines = [
    '# Gatewright change review',
    '',
    `Compared every one of ${d.cases} situations over ${d.facts.length} facts. ${d.changedCases} situations get a different decision.`,
    `Circuit size: ${d.gatesBefore} -> ${d.gatesAfter} NAND gates.`,
  ]
  if (d.addedFacts.length) lines.push(`New facts: ${d.addedFacts.join(', ')}`)
  if (d.removedFacts.length) lines.push(`Dropped facts: ${d.removedFacts.join(', ')}`)
  for (const o of d.outputs) {
    lines.push('', `## ${o.name}: ${o.status}`)
    if (o.status !== 'changed') continue
    lines.push(`Now YES in ${o.newlyYes.length} more situations${o.yesWhen?.length ? ', when:' : ''}`)
    o.yesWhen?.forEach((w) => lines.push(`- ${w}`))
    lines.push(`Now NO in ${o.newlyNo.length} more situations${o.noWhen?.length ? ', when:' : ''}`)
    o.noWhen?.forEach((w) => lines.push(`- ${w}`))
  }
  lines.push('', '## Before', '```', before.trim(), '```', '', '## After', '```', after.trim(), '```')
  return lines.join('\n') + '\n'
}
