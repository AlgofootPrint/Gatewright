import { minimise, type Implicant } from './compile'

/** Turns a truth table read from chain into an editable Gatewright policy (minimised sum of products). */
export function decompile(nIn: number, nOut: number, rows: number[], label = 'circuit'): string {
  const inName = (i: number) => `in${i}`
  const term = (imp: Implicant, many: boolean) => {
    const lits: string[] = []
    for (let i = 0; i < nIn; i++) if ((imp.mask >> i) & 1) lits.push(((imp.bits >> i) & 1 ? '' : 'not ') + inName(i))
    if (!lits.length) return 'true'
    return many && lits.length > 1 ? `(${lits.join(' and ')})` : lits.join(' and ')
  }
  let out = `# Decompiled from ${label}: ${nIn} inputs, ${nOut} outputs.\n# Rename the facts to give them meaning; the logic is exact.\n`
  for (let i = 0; i < nIn; i++) out += `input  ${inName(i)}\n`
  out += '\n'
  for (let j = 0; j < nOut; j++) {
    const on = rows.map((y, x) => ((y >> j) & 1 ? x : -1)).filter((x) => x >= 0)
    const cover = minimise(nIn, on)
    const expr = cover.length ? cover.map((c) => term(c, cover.length > 1)).join(' or ') : 'false'
    out += `output out${j} = ${expr}\n`
  }
  return out
}
