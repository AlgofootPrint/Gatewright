// Renders a NAND netlist as a layered "die" schematic. Every wire and gate carries data-w (the wire
// index it drives) so live signal values can be painted without re-rendering.
import type { Netlist } from '../core/compile'

const COL = 60
const ROW = 34
const PAD = 26
export const DIE_RENDER_LIMIT = 320

export function simulateWires(net: Netlist, x: number): Uint8Array {
  const w = new Uint8Array(2 + net.nIn + net.gates.length)
  w[1] = 1
  for (let i = 0; i < net.nIn; i++) w[2 + i] = (x >> i) & 1
  let k = 2 + net.nIn
  for (const g of net.gates) w[k++] = 1 - (w[g.a] & w[g.b])
  return w
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function renderDie(net: Netlist, levels: number[], inputNames: string[], outputNames: string[], interactive = true): string {
  if (net.gates.length > DIE_RENDER_LIMIT) {
    return `<p class="die-note">${net.gates.length} gates: too dense to draw legibly. The netlist, truth table and proofs below are complete.</p>`
  }
  const nIn = net.nIn
  const depth = levels.length ? Math.max(...levels) : 0
  const labelW = Math.min(170, 24 + Math.max(...inputNames.map((n) => n.length)) * 7.2)
  const outLabelW = Math.min(190, 40 + Math.max(...outputNames.map((n) => n.length)) * 7.4)
  const firstOut = 2 + nIn + net.gates.length - net.nOut

  const cols: number[][] = Array.from({ length: depth + 1 }, () => [])
  levels.forEach((lv, i) => cols[lv].push(i))
  const maxRows = Math.max(nIn, net.nOut, ...cols.map((c) => c.length), 2)
  const H = maxRows * ROW
  const top = PAD + 14
  const y = new Float64Array(2 + nIn + net.gates.length)
  const x = new Float64Array(2 + nIn + net.gates.length)
  const L = labelW
  const spread = (count: number, k: number) => top + (H - count * ROW) / 2 + k * ROW + ROW / 2

  const usesConst = net.gates.some((g) => g.a < 2 || g.b < 2)
  y[0] = top - 12; y[1] = top - 12; x[0] = L; x[1] = L
  for (let i = 0; i < nIn; i++) { y[2 + i] = spread(nIn, i); x[2 + i] = L }
  for (let lv = 1; lv <= depth; lv++) {
    const ids = cols[lv]
    const bary = new Map<number, number>()
    for (const i of ids) { const g = net.gates[i]; bary.set(i, (y[g.a] + y[g.b]) / 2 + (2 + nIn + i >= firstOut ? 1e4 * 0 : 0)) }
    ids.sort((a, b) => bary.get(a)! - bary.get(b)!)
    ids.forEach((i, k) => {
      const w = 2 + nIn + i
      y[w] = spread(ids.length, k)
      x[w] = L + 40 + (lv - 1) * COL
    })
  }
  const xOut = L + 40 + Math.max(depth, 1) * COL + 6
  const W = xOut + outLabelW
  const Ht = top + H + PAD

  const parts: string[] = []
  // grid
  parts.push(`<g class="grid">${Array.from({ length: Math.ceil(W / 30) }, (_, i) => `<line x1="${i * 30}" y1="0" x2="${i * 30}" y2="${Ht}"/>`).join('')}</g>`)
  // wires
  const wires: string[] = []
  const pin = (w: number) => (w < 2 + nIn ? x[w] : x[w] + 14)
  net.gates.forEach((g, i) => {
    const w = 2 + nIn + i
    const gx = x[w] - 11
    const lv = levels[i]
    const drawn = g.a === g.b ? [[g.a, y[w]]] : [[g.a, y[w] - 5], [g.b, y[w] + 5]]
    for (const [src, dy] of drawn) {
      const sx = pin(src), sy = y[src]
      const mx = (sx + gx) / 2
      wires.push(`<path pathLength="1" class="w" data-w="${src}" style="--lv:${lv}" d="M${sx.toFixed(1)} ${sy.toFixed(1)}C${mx.toFixed(1)} ${sy.toFixed(1)} ${mx.toFixed(1)} ${dy.toFixed(1)} ${gx.toFixed(1)} ${dy.toFixed(1)}"/>`)
    }
  })
  for (let j = 0; j < net.nOut; j++) {
    const w = firstOut + j
    const oy = spread(net.nOut, j)
    const sx = pin(w), sy = y[w]
    const mx = (sx + xOut) / 2
    wires.push(`<path pathLength="1" class="w out" data-w="${w}" style="--lv:${depth + 1}" d="M${sx.toFixed(1)} ${sy.toFixed(1)}C${mx.toFixed(1)} ${sy.toFixed(1)} ${mx.toFixed(1)} ${oy.toFixed(1)} ${xOut} ${oy.toFixed(1)}"/>`)
  }
  parts.push(`<g class="wires">${wires.join('')}</g>`)
  // const rails
  if (usesConst) parts.push(`<g class="rail"><text x="${L - 8}" y="${top - 9}" text-anchor="end">0 / 1</text></g>`)
  // input terminals
  parts.push(`<g class="ins">${inputNames.map((n, i) => {
    const yy = y[2 + i]
    return `<g class="term" data-w="${2 + i}"${interactive ? ` data-in="${i}" role="button" tabindex="0" aria-label="Toggle ${esc(n)}"` : ''}><text x="${L - 14}" y="${yy + 4}" text-anchor="end">${esc(n)}</text><circle cx="${L - 4}" cy="${yy}" r="4"/></g>`
  }).join('')}</g>`)
  // gates
  parts.push(`<g class="gates">${net.gates.map((_, i) => {
    const w = 2 + nIn + i
    const gx = x[w] - 11, gy = y[w]
    return `<g class="g${w >= firstOut ? ' og' : ''}" data-w="${w}" style="--lv:${levels[i]}"><path d="M${gx} ${gy - 9}h10a9 9 0 0 1 0 18h-10z"/><circle cx="${gx + 21.5}" cy="${gy}" r="2.6"/></g>`
  }).join('')}</g>`)
  // outputs
  parts.push(`<g class="outs">${outputNames.map((n, j) => {
    const oy = spread(net.nOut, j)
    return `<g class="term o" data-w="${firstOut + j}"><circle cx="${xOut + 4}" cy="${oy}" r="5"/><text x="${xOut + 16}" y="${oy + 4}">${esc(n)}</text></g>`
  }).join('')}</g>`)

  return `<svg class="die-svg${interactive ? '' : ' inert'}"${interactive ? '' : ' aria-hidden="true" focusable="false"'} viewBox="0 0 ${W.toFixed(0)} ${Ht.toFixed(0)}" style="--w:${W.toFixed(0)}px" role="img" aria-label="Schematic of ${net.gates.length} NAND gates across ${depth} levels">${parts.join('')}</svg>`
}

export function paintDie(root: Element, values: Uint8Array) {
  root.querySelectorAll<SVGElement>('[data-w]').forEach((el) => {
    el.classList.toggle('hi', values[Number(el.dataset.w)] === 1)
  })
}
