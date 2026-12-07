// Builds a change-review report as a real PDF, entirely in the browser (jsPDF is loaded on demand).
import type { PolicyDiff } from './diff'

const INK: [number, number, number] = [20, 19, 15]
const PAPER: [number, number, number] = [242, 238, 228]
const CARD: [number, number, number] = [250, 248, 242]
const SUNK: [number, number, number] = [233, 228, 215]
const MUTE: [number, number, number] = [107, 102, 88]
const SIG: [number, number, number] = [228, 71, 43]
const SIG_INK: [number, number, number] = [184, 50, 26]
const OK: [number, number, number] = [28, 115, 84]

export async function fingerprint(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface OnchainCheck { cpuIndex: number; processor: string; circuitId: string; matched: number; total: number; block: string }
export async function changeReviewPdf(d: PolicyDiff, before: string, after: string, opts: { sample?: boolean; onchain?: OnchainCheck | null } = {}): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 48
  const CW = W - 2 * M
  let y = 0
  const fp = await fingerprint(before + '\n---\n' + after)
  const when = new Date()
  const stamp = when.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'

  const fill = (c: [number, number, number]) => doc.setFillColor(c[0], c[1], c[2])
  const stroke = (c: [number, number, number]) => doc.setDrawColor(c[0], c[1], c[2])
  const color = (c: [number, number, number]) => doc.setTextColor(c[0], c[1], c[2])
  const font = (f: 'helvetica' | 'courier' | 'times', style: 'normal' | 'bold' | 'italic' = 'normal', size = 10) => { doc.setFont(f, style); doc.setFontSize(size) }

  const mark = (x: number, yy: number, s: number) => {
    fill(INK); doc.roundedRect(x, yy, s, s, s * 0.22, s * 0.22, 'F')
    fill(PAPER)
    doc.rect(x + s * 0.2, yy + s * 0.22, s * 0.27, s * 0.56, 'F')
    doc.circle(x + s * 0.47, yy + s * 0.5, s * 0.28, 'F')
    stroke(SIG); doc.setLineWidth(s * 0.055); doc.circle(x + s * 0.83, yy + s * 0.5, s * 0.07, 'S')
    stroke(INK); doc.setLineWidth(s * 0.038)
    ;[[0.33, 0.1], [0.41, 0.055], [0.5, 0.13], [0.59, 0.055], [0.67, 0.1]].forEach(([fy, len]) => doc.line(x + s * 0.2, yy + s * fy, x + s * (0.2 + len), yy + s * fy))
  }

  const pageChrome = () => {
    fill(PAPER); doc.rect(0, 0, W, H, 'F')
    fill(INK); doc.rect(0, 0, W, 34, 'F')
    font('courier', 'bold', 9); color(PAPER)
    doc.text('GATEWRIGHT  ·  CHANGE REVIEW REPORT', M, 21)
    doc.text(`FP ${fp.slice(0, 16).toUpperCase()}`, W - M, 21, { align: 'right' })
    y = 60
  }
  const ensure = (h: number) => { if (y + h > H - 56) { doc.addPage(); pageChrome() } }
  const para = (text: string, size = 10, c = INK, f: 'helvetica' | 'courier' | 'times' = 'helvetica', style: 'normal' | 'bold' | 'italic' = 'normal', lead = 1.45) => {
    font(f, style, size); color(c)
    const lines = doc.splitTextToSize(text, CW) as string[]
    for (const l of lines) { ensure(size * lead); doc.text(l, M, y + size); y += size * lead }
  }

  // ---- cover block
  pageChrome()
  mark(M, y, 40)
  font('times', 'normal', 30); color(INK)
  doc.text('Change review', M + 54, y + 22)
  font('helvetica', 'normal', 10); color(MUTE)
  doc.text(`Generated ${stamp} in the browser by Gatewright`, M + 54, y + 38)
  y += 64
  if (opts.sample) {
    fill([248, 223, 214]); doc.roundedRect(M, y, CW, 24, 4, 4, 'F')
    font('helvetica', 'bold', 9); color(SIG_INK)
    doc.text('SAMPLE REPORT  ·  Assurance-tier reports add a named reviewer and signature.', M + 10, y + 15)
    y += 36
  }

  // ---- metrics
  const boxW = (CW - 16) / 3
  const metrics: [string, string, [number, number, number]][] = [
    ['SITUATIONS COMPARED', String(d.cases), INK],
    ['DECIDED DIFFERENTLY', `${d.changedCases}  (${d.cases ? Math.round((d.changedCases / d.cases) * 100) : 0}%)`, d.changedCases ? SIG_INK : OK],
    ['CIRCUIT SIZE (NAND)', `${d.gatesBefore} -> ${d.gatesAfter}`, INK],
  ]
  metrics.forEach(([k, v, c], i) => {
    const x = M + i * (boxW + 8)
    fill(CARD); stroke([210, 205, 192]); doc.setLineWidth(0.6); doc.roundedRect(x, y, boxW, 62, 5, 5, 'FD')
    font('courier', 'bold', 7.5); color(MUTE); doc.text(k, x + 12, y + 18)
    font('times', 'normal', 24); color(c); doc.text(v, x + 12, y + 46)
  })
  y += 80

  if (opts.onchain) {
    const c = opts.onchain
    const pass = c.matched === c.total
    ensure(64)
    fill(pass ? [221, 236, 228] : [248, 223, 214]); doc.roundedRect(M, y, CW, 52, 5, 5, 'F')
    font('courier', 'bold', 7.5); color(MUTE); doc.text('ON-CHAIN CHECK  ·  X LAYER MAINNET', M + 12, y + 16)
    font('helvetica', 'bold', 10.5); color(pass ? OK : SIG_INK)
    doc.text(pass ? `The current version is live: circuit #${c.circuitId} on TapeOut CPU #${c.cpuIndex} matches it on ${c.matched}/${c.total} inputs.` : `Circuit #${c.circuitId} on CPU #${c.cpuIndex} differs from the current version on ${c.total - c.matched}/${c.total} inputs.`, M + 12, y + 31)
    font('courier', 'normal', 7.5); color(MUTE)
    doc.text(`processor ${c.processor} · eval() on every input · block ${c.block}`, M + 12, y + 44)
    y += 66
  }
  para(`Method: both versions were evaluated in every one of the ${d.cases} combinations of their ${d.facts.length} facts (${d.facts.join(', ')}). Facts are matched by name; a fact missing from one version is ignored by it. Each change is described as a minimised condition (Quine-McCluskey), so every situation listed below is exact, not sampled.`, 9.5, MUTE)
  y += 6
  if (d.addedFacts.length) para(`New facts in the proposed version: ${d.addedFacts.join(', ')}`, 9.5, INK, 'helvetica', 'bold')
  if (d.removedFacts.length) para(`Facts dropped by the proposed version: ${d.removedFacts.join(', ')}`, 9.5, INK, 'helvetica', 'bold')
  y += 8

  // ---- per verdict
  for (const o of d.outputs) {
    ensure(46)
    stroke(INK); doc.setLineWidth(1); doc.line(M, y, M + CW, y)
    y += 8
    font('courier', 'bold', 12); color(INK); doc.text(o.name, M, y + 12)
    const label = o.status === 'same' ? `Unchanged in all ${d.cases} situations` : o.status === 'added' ? 'New verdict' : o.status === 'removed' ? 'Verdict removed' : `${o.newlyYes.length + o.newlyNo.length} situations change`
    font('helvetica', 'bold', 9); color(o.status === 'same' ? OK : o.status === 'changed' ? SIG_INK : MUTE)
    doc.text(label, M + CW, y + 12, { align: 'right' })
    y += 24
    if (o.status !== 'changed') { y += 6; continue }
    const block = (tag: string, n: number, list: string[] | null, tagFill: [number, number, number]) => {
      if (!n) return
      ensure(30)
      fill(tagFill); doc.roundedRect(M, y, 64, 16, 3, 3, 'F')
      font('courier', 'bold', 8); color([255, 255, 255]); doc.text(tag, M + 32, y + 11, { align: 'center' })
      font('helvetica', 'normal', 9.5); color(INK); doc.text(`in ${n} situation${n > 1 ? 's' : ''}, when:`, M + 72, y + 11.5)
      y += 24
      for (const w of list ?? [`${n} situations (too many facts to summarise)`]) {
        font('courier', 'normal', 9)
        const lines = doc.splitTextToSize(w, CW - 24) as string[]
        const h = lines.length * 12 + 10
        ensure(h + 6)
        fill(SUNK); doc.roundedRect(M + 8, y, CW - 8, h, 3, 3, 'F')
        color(INK); lines.forEach((l, k) => doc.text(l, M + 16, y + 14 + k * 12))
        y += h + 6
      }
      y += 6
    }
    block('NO -> YES', o.newlyYes.length, o.yesWhen, SIG_INK)
    block('YES -> NO', o.newlyNo.length, o.noWhen, INK)
  }

  // ---- source appendix
  const source = (title: string, text: string) => {
    font('courier', 'normal', 8)
    const need = (doc.splitTextToSize(text.trim(), CW - 20) as string[]).length * 10.5 + 44
    if (need > H - 56 - y && need < H - 140) { doc.addPage(); pageChrome() } else ensure(40)
    y += 6
    font('courier', 'bold', 9); color(MUTE); doc.text(title, M, y + 9); y += 16
    font('courier', 'normal', 8)
    const lines = doc.splitTextToSize(text.trim(), CW - 20) as string[]
    // keep a block that fits on one page together
    if (lines.length * 10.5 + 22 > H - 56 - y && lines.length * 10.5 + 22 < H - 140) { doc.addPage(); pageChrome() }
    let i = 0
    while (i < lines.length) {
      const room = Math.max(1, Math.floor((H - 56 - y - 12) / 10.5))
      if (room < 3) { doc.addPage(); pageChrome(); continue }
      const chunk = lines.slice(i, i + room)
      fill(INK); doc.roundedRect(M, y, CW, chunk.length * 10.5 + 14, 4, 4, 'F')
      color(SUNK); chunk.forEach((l, k) => doc.text(l, M + 10, y + 14 + k * 10.5))
      y += chunk.length * 10.5 + 22
      i += chunk.length
    }
  }
  source('CURRENT VERSION', before)
  source('PROPOSED VERSION', after)

  // ---- footers
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    stroke([200, 195, 182]); doc.setLineWidth(0.5); doc.line(M, H - 40, W - M, H - 40)
    font('helvetica', 'normal', 8); color(MUTE)
    doc.text(`SHA-256 of both versions: ${fp}`, M, H - 26)
    doc.text(`Page ${i} of ${pages}`, W - M, H - 26, { align: 'right' })
  }
  return doc.output('blob')
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
