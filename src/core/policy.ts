// Gatewright policy language.
//
//   input  cfo_signed   "CFO co-signed the request"
//   input  over_limit   "Amount is above the daily limit"
//   output approve = not over_limit or cfo_signed
//
// Operators (loosest to tightest): or | ,  xor ^ ,  and & ,  not ! ~ . Parentheses group.
// Constants: true / false / 1 / 0. Comments start with # or //.

export type Expr =
  | { k: 'var'; i: number }
  | { k: 'const'; v: 0 | 1 }
  | { k: 'not'; a: Expr }
  | { k: 'and' | 'or' | 'xor'; a: Expr; b: Expr }

export interface PolicyInput { name: string; note: string }
export interface PolicyOutput { name: string; note: string; expr: Expr; source: string }
export interface Policy { inputs: PolicyInput[]; outputs: PolicyOutput[] }

export interface PolicyError { line: number; col: number; message: string }

export const MAX_INPUTS = 12
export const MAX_OUTPUTS = 8

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/
const RESERVED = new Set(['and', 'or', 'not', 'xor', 'true', 'false', 'input', 'output'])

export class PolicySyntaxError extends Error {
  constructor(public readonly detail: PolicyError) {
    super(`line ${detail.line}: ${detail.message}`)
  }
}

type Tok = { t: string; col: number }

function lex(src: string, line: number, offset: number): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\t') { i++; continue }
    if ('()!~&|^'.includes(c)) {
      // accept && and || as aliases
      if ((c === '&' || c === '|') && src[i + 1] === c) { out.push({ t: c, col: offset + i }); i += 2; continue }
      out.push({ t: c, col: offset + i }); i++; continue
    }
    const m = /^[A-Za-z_][A-Za-z0-9_]*|^[01]\b/.exec(src.slice(i))
    if (!m) throw new PolicySyntaxError({ line, col: offset + i + 1, message: `Unexpected character "${c}"` })
    out.push({ t: m[0], col: offset + i })
    i += m[0].length
  }
  return out
}

function parseExpr(toks: Tok[], names: Map<string, number>, line: number, endCol: number): Expr {
  let p = 0
  const peek = () => toks[p]?.t.toLowerCase()
  const fail = (message: string, tok = toks[p]): never => {
    throw new PolicySyntaxError({ line, col: (tok ? tok.col : endCol) + 1, message })
  }
  const or = (): Expr => {
    let a = xor()
    while (peek() === 'or' || peek() === '|') { p++; a = { k: 'or', a, b: xor() } }
    return a
  }
  const xor = (): Expr => {
    let a = and()
    while (peek() === 'xor' || peek() === '^') { p++; a = { k: 'xor', a, b: and() } }
    return a
  }
  const and = (): Expr => {
    let a = unary()
    while (peek() === 'and' || peek() === '&') { p++; a = { k: 'and', a, b: unary() } }
    return a
  }
  const unary = (): Expr => {
    const t = peek()
    if (t === 'not' || t === '!' || t === '~') { p++; return { k: 'not', a: unary() } }
    if (t === '(') {
      p++
      const e = or()
      if (peek() !== ')') fail('Missing closing parenthesis')
      p++
      return e
    }
    if (t === undefined) fail('Expression ends too early')
    const raw = toks[p].t
    if (t === 'true' || t === '1') { p++; return { k: 'const', v: 1 } }
    if (t === 'false' || t === '0') { p++; return { k: 'const', v: 0 } }
    if (!IDENT.test(raw) || RESERVED.has(t!)) fail(`Expected a fact name, got "${raw}"`)
    const idx = names.get(raw)
    if (idx === undefined) fail(`Unknown fact "${raw}". Declare it first: input ${raw}`)
    p++
    return { k: 'var', i: idx! }
  }
  const e = or()
  if (p < toks.length) fail(`Unexpected "${toks[p].t}"`)
  return e
}

export function parsePolicy(text: string): Policy {
  const inputs: PolicyInput[] = []
  const outputs: PolicyOutput[] = []
  const names = new Map<string, number>()
  const outNames = new Set<string>()
  const lines = text.split(/\r?\n/)
  lines.forEach((rawLine, li) => {
    const line = li + 1
    const stripped = rawLine.replace(/(#|\/\/).*$/, '')
    if (!stripped.trim()) return
    const m = /^\s*(input|output)\s+([A-Za-z_][A-Za-z0-9_]*)?(.*)$/i.exec(stripped)
    if (!m) throw new PolicySyntaxError({ line, col: 1, message: 'Lines start with "input" or "output"' })
    const kind = m[1].toLowerCase()
    const name = m[2]
    if (!name) throw new PolicySyntaxError({ line, col: m[1].length + 2, message: `Name the ${kind}` })
    if (RESERVED.has(name.toLowerCase())) throw new PolicySyntaxError({ line, col: 1, message: `"${name}" is a reserved word` })
    const rest = m[3]
    const noteMatch = /"([^"]*)"\s*$/.exec(rawLine)
    const note = noteMatch ? noteMatch[1] : ''
    if (kind === 'input') {
      if (names.has(name)) throw new PolicySyntaxError({ line, col: 1, message: `Fact "${name}" is declared twice` })
      if (rest.replace(/"[^"]*"\s*$/, '').trim()) throw new PolicySyntaxError({ line, col: 1, message: 'An input line is: input name "optional note"' })
      if (outputs.length) throw new PolicySyntaxError({ line, col: 1, message: 'Declare every input before the first output' })
      names.set(name, inputs.length)
      inputs.push({ name, note })
      if (inputs.length > MAX_INPUTS) throw new PolicySyntaxError({ line, col: 1, message: `At most ${MAX_INPUTS} inputs per circuit` })
    } else {
      if (outNames.has(name) || names.has(name)) throw new PolicySyntaxError({ line, col: 1, message: `Name "${name}" is already used` })
      const eq = rest.indexOf('=')
      if (eq < 0) throw new PolicySyntaxError({ line, col: 1, message: `Write: output ${name} = <rule>` })
      let body = rest.slice(eq + 1)
      body = body.replace(/"[^"]*"\s*$/, '')
      const startCol = stripped.length - rest.length + eq + 1
      if (!body.trim()) throw new PolicySyntaxError({ line, col: startCol + 1, message: 'The rule is empty' })
      const toks = lex(body, line, startCol)
      const expr = parseExpr(toks, names, line, startCol + body.length)
      outNames.add(name)
      outputs.push({ name, note, expr, source: body.trim() })
      if (outputs.length > MAX_OUTPUTS) throw new PolicySyntaxError({ line, col: 1, message: `At most ${MAX_OUTPUTS} outputs per circuit` })
    }
  })
  if (!inputs.length) throw new PolicySyntaxError({ line: 1, col: 1, message: 'Declare at least one input' })
  if (!outputs.length) throw new PolicySyntaxError({ line: lines.length, col: 1, message: 'Add at least one output rule' })
  return { inputs, outputs }
}

export function evalExpr(e: Expr, x: number): number {
  switch (e.k) {
    case 'var': return (x >> e.i) & 1
    case 'const': return e.v
    case 'not': return 1 - evalExpr(e.a, x)
    case 'and': return evalExpr(e.a, x) & evalExpr(e.b, x)
    case 'or': return evalExpr(e.a, x) | evalExpr(e.b, x)
    case 'xor': return evalExpr(e.a, x) ^ evalExpr(e.b, x)
  }
}

/** Truth table: row x (inputs packed LSB-first) -> output bits packed LSB-first. */
export function truthTable(p: Policy): number[] {
  const n = 1 << p.inputs.length
  const rows = new Array<number>(n)
  for (let x = 0; x < n; x++) {
    let y = 0
    p.outputs.forEach((o, j) => { y |= evalExpr(o.expr, x) << j })
    rows[x] = y
  }
  return rows
}
