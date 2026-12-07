import './styles.css'
import { parsePolicy, PolicySyntaxError, MAX_INPUTS, type Policy } from './core/policy'
import { compile, type CompileResult } from './core/compile'
import { TEMPLATES } from './core/templates'
import { solidityGuard, viemSnippet, encodeShare, decodeShare } from './core/exporters'
import { decompile } from './core/decompile'
import { diffPolicies, reportMarkdown, type PolicyDiff } from './core/diff'
import { waitlistHref } from './core/links'
import { changeReviewPdf, downloadBlob, type OnchainCheck } from './core/pdf'
const LIVE_CIRCUIT = 12n // the treasury spend guard, taped out on CPU 12
import { renderDie, paintDie, simulateWires } from './ui/die'
import {
  DEFAULT_CPU, EXPLORER, FACTORY, circuitInfo, connectWallet, cpuCount, cpuInfo, evalAll, injected,
  nandBalance, okb, pub, rehearseTapeout, short, tapeout, tapeoutCost, type CircuitInfo, type CpuInfo,
} from './core/chain'
import type { Address, Hex } from 'viem'

// ---------------------------------------------------------------- state
type Fab =
  | { s: 'idle' }
  | { s: 'busy'; label: string; hash?: Hex }
  | { s: 'done'; circuitId: bigint; hash: Hex; cpu: CpuInfo; proof: 'running' | 'pass' | 'fail' | 'error'; done?: number; total?: number; msg?: string }
  | { s: 'error'; msg: string }

const st = {
  text: TEMPLATES[0].text,
  template: TEMPLATES[0].id as string | null,
  policy: null as Policy | null,
  result: null as CompileResult | null,
  error: null as { line: number; message: string } | null,
  x: 0,
  view: 'die' as 'die' | 'table',
  exportTab: 'sol' as 'sol' | 'ts' | 'hex',
  cpuIndex: DEFAULT_CPU,
  cpu: null as CpuInfo | null,
  cpuErr: '',
  cpus: 0,
  block: 0n,
  chainAt: '',
  chainErr: '',
  account: null as Address | null,
  have: 0n,
  fab: { s: 'idle' } as Fab,
  rehearsal: { s: 'idle' } as { s: 'idle' } | { s: 'busy' } | { s: 'ok'; id: bigint; hex: string } | { s: 'err'; msg: string; hex: string },
}

const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// ---------------------------------------------------------------- shell
const ICON = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="currentColor"/><path d="M13 14h17a18 18 0 0 1 0 36H13z" fill="var(--paper)"/><circle cx="53" cy="32" r="4.6" fill="none" stroke="var(--sig)" stroke-width="3.6"/><path d="M13 21h6M13 26.5h3.5M13 32h8.5M13 37.5h3.5M13 43h6" stroke="currentColor" stroke-width="2.4"/></svg>`

$('#app').innerHTML = `
<header class="top">
  <a class="brand" href="#top" aria-label="Gatewright home">${ICON}<span>Gatewright</span></a>
  <nav aria-label="Sections">
    <a href="#workbench">Workbench</a><a href="#prove">Prove</a><a href="#review">Change review</a><a href="#how">How it works</a><a href="#business">Pricing</a><a href="${waitlistHref()}">Early access</a>
  </nav>
  <div class="chainchip" id="chainchip" aria-live="polite"><i></i><span>Connecting to X Layer…</span></div>
</header>

<main id="top">
  <section class="hero">
    <div class="hero-copy">
      <p class="eyebrow">TapeOut circuits for people who write rules, not Verilog</p>
      <h1>Write the rule.<br/><em>Ship it as silicon.</em></h1>
      <p class="lede">Gatewright compiles plain business rules — who may spend, who gets refunded, when a policy pays out — into the smallest NAND circuit it can find, proves it against every possible input, and tapes it out on X Layer from your own wallet. After that, any contract or person can check a decision with one <code>eval()</code> call. Nobody can quietly change the rule.</p>
      <div class="cta">
        <a class="btn primary" href="#workbench">Open the workbench</a>
        <a class="btn ghost" href="#prove">Prove a live circuit</a>
      </div>
    </div>
    <aside class="sheet" aria-label="Example compiled circuit">
      <div class="sheet-head"><span>SPEC SHEET</span><span id="sheet-id">—</span></div>
      <div class="sheet-die" id="sheet-die"></div>
      <dl class="sheet-dl" id="sheet-dl"></dl>
    </aside>
  </section>

  <section class="ticker" aria-label="Live X Layer data">
    <div><span class="k">TapeOut CPUs on X Layer</span><span class="v" id="t-cpus">…</span></div>
    <div><span class="k">Tape-out fee</span><span class="v" id="t-fee">…</span></div>
    <div><span class="k">Price per NAND gate</span><span class="v" id="t-nand">…</span></div>
    <div><span class="k">Latest block</span><span class="v" id="t-block">…</span></div>
    <p class="src" id="t-src">Read from the TapeOut factory <a href="${EXPLORER}/address/${FACTORY}" target="_blank" rel="noopener">${short(FACTORY)}</a> on X Layer.</p>
  </section>

  <section class="bench" id="workbench" aria-labelledby="wb-h">
    <div class="sec-head">
      <p class="num">01</p>
      <div><h2 id="wb-h">Workbench</h2><p>Write or pick a rule. It compiles as you type, and every possible input is checked before anything reaches the chain.</p></div>
    </div>
    <div class="tpls" role="tablist" aria-label="Templates" id="tpls"></div>
    <div class="grid3">
      <div class="panel rulebook">
        <div class="ph"><h3>Rulebook</h3><button class="btn small" id="add-fact" title="Add a yes/no fact">+ Fact</button><button class="btn small" id="add-verdict" title="Add a verdict rule">+ Verdict</button><button class="link" id="share">Copy share link</button></div>
        <div class="editor" id="editor">
          <div class="gutter" id="gutter" aria-hidden="true"></div>
          <div class="code"><pre class="hl" id="hl" aria-hidden="true"></pre><textarea id="src" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Policy source" aria-describedby="err"></textarea></div>
        </div>
        <p class="err" id="err" role="status"></p>
        <div class="summary" id="summary" aria-live="polite"></div>
        <details class="syntax"><summary>Syntax</summary>
          <p><code>input name "note"</code> declares a yes/no fact (up to 12). <code>output name = rule</code> defines a verdict (up to 8). Rules use <code>and</code> <code>or</code> <code>xor</code> <code>not</code> and parentheses; <code>&amp;</code> <code>|</code> <code>^</code> <code>!</code> work too. Lines starting with <code>#</code> are comments.</p>
        </details>
      </div>

      <div class="panel diepanel">
        <div class="ph">
          <h3>Circuit</h3>
          <div class="seg" role="tablist" aria-label="Circuit view">
            <button role="tab" id="v-die" aria-selected="true">Schematic</button>
            <button role="tab" id="v-table" aria-selected="false">Truth table</button>
          </div>
        </div>
        <div class="metrics" id="metrics"></div>
        <div class="dieview" id="dieview"></div>
        <p class="swipe" aria-hidden="true">Swipe the schematic to see the outputs →</p>
        <div class="tableview" id="tableview" hidden></div>
        <div class="tryit">
          <div class="facts" id="facts" aria-label="Try the facts"></div>
          <div class="verdicts" id="verdicts" aria-live="polite"></div>
        </div>
      </div>

      <div class="panel fab" id="fab-panel">
        <div class="ph"><h3>Fab</h3><span class="tag">X Layer · chain 196</span></div>
        <div id="fab"></div>
      </div>
    </div>

    <div class="panel exports">
      <div class="ph">
        <h3>Use it from code</h3>
        <div class="seg" role="tablist" aria-label="Export format">
          <button role="tab" data-x="sol" aria-selected="true">Solidity guard</button>
          <button role="tab" data-x="ts" aria-selected="false">TypeScript (viem)</button>
          <button role="tab" data-x="hex" aria-selected="false">TAP-02 netlist</button>
        </div>
        <button class="btn small" id="copy">Copy</button>
      </div>
      <pre class="codeblock" id="exportcode" tabindex="0"></pre>
    </div>
  </section>

  <section class="prove" id="prove" aria-labelledby="pv-h">
    <div class="sec-head">
      <p class="num">02</p>
      <div><h2 id="pv-h">Prove any circuit on X Layer</h2><p>Point at any taped-out circuit. Gatewright calls the processor's <code>eval()</code> for every input, rebuilds its truth table from chain, and tells you whether it implements your rule — with counterexamples if not. Read-only: no wallet, no gas.</p></div>
    </div>
    <form class="panel proveform" id="proveform">
      <label>CPU index<input id="p-cpu" inputmode="numeric" value="${DEFAULT_CPU}" /></label>
      <label>Circuit ID<input id="p-id" inputmode="numeric" value="12" /></label>
      <button class="btn primary" type="submit" id="p-go">Read from chain</button>
      <div class="chips" aria-label="Examples"><span>Try:</span>
        <button type="button" class="chip feat" data-cpu="12" data-id="12">CPU 12 · #12 · Gatewright treasury guard</button>
        <button type="button" class="chip" data-cpu="12" data-id="1">CPU 12 · #1</button>
        <button type="button" class="chip" data-cpu="0" data-id="2">CPU 0 · #2</button>
        <button type="button" class="chip" data-cpu="0" data-id="1">CPU 0 · #1</button>
      </div>
    </form>
    <div id="proveout" aria-live="polite"></div>
  </section>


  <section class="review" id="review" aria-labelledby="cr-h">
    <div class="sec-head">
      <p class="num">03</p>
      <div><h2 id="cr-h">Change review <span class="badge">Studio preview</span></h2><p>Rules change every quarter. Before you tape out a new version, see exactly which situations it decides differently. Gatewright compares the two versions in every possible situation, not line by line.</p></div>
    </div>
    <div class="crgrid">
      <div class="panel">
        <div class="ph"><h3>Current version</h3><button class="link" id="cr-load">Use the workbench rule</button></div>
        <div class="editor" data-ed="a"><div class="code"><pre class="hl" aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Current version of the rule"></textarea></div></div>
        <p class="err" data-err="a" role="status"></p>
      </div>
      <div class="panel">
        <div class="ph"><h3>Proposed version</h3><button class="link" id="cr-reset">Reset example</button></div>
        <div class="editor" data-ed="b"><div class="code"><pre class="hl" aria-hidden="true"></pre><textarea spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Proposed version of the rule"></textarea></div></div>
        <p class="err" data-err="b" role="status"></p>
      </div>
    </div>
    <div class="panel crout" id="crout" aria-live="polite"></div>
  </section>
  <section class="how" id="how" aria-labelledby="how-h">
    <div class="sec-head"><p class="num">04</p><div><h2 id="how-h">How it works</h2><p>From a sentence to a circuit anyone can audit, in four steps.</p></div></div>
    <ol class="steps">
      <li><span>Write</span><p>Facts are yes/no questions your app already knows. Verdicts are rules over them. No circuit design needed.</p></li>
      <li><span>Minimise</span><p>The compiler tries four forms (direct, Quine–McCluskey sum-of-products, product-of-sums, mixed), shares common logic, and keeps the cheapest. Fewer gates means fewer NAND transistors to buy.</p></li>
      <li><span>Verify</span><p>The chosen netlist is simulated against the rule for every possible input before you can tape it out. If one row differs, nothing ships.</p></li>
      <li><span>Tape out &amp; prove</span><p>Your wallet mints the NANDs and calls <code>tapeout()</code> on a TapeOut CPU. Gatewright then re-reads the live circuit with <code>eval()</code> and confirms it row by row.</p></li>
    </ol>
  </section>

  <section class="uses" aria-labelledby="uses-h">
    <div class="sec-head"><p class="num">05</p><div><h2 id="uses-h">Who it's for</h2><p>Teams whose decisions must be explainable after the fact, and who lose money or trust when a rule silently changes.</p></div></div>
    <div class="usegrid" id="usegrid"></div>
  </section>

  <section class="business" id="business" aria-labelledby="biz-h">
    <div class="sec-head"><p class="num">06</p><div><h2 id="biz-h">Pricing</h2><p>Compiling and proving stay free, because more audited circuits on X Layer is the point. Teams pay for what they keep using: history, monitoring and evidence.</p></div></div>
    <div class="tiers">
      <article><h3>Workbench</h3><p class="price">Free</p><ul><li>Compile, minimise and verify</li><li>Tape out from your own wallet</li><li>Prove any circuit on X Layer</li><li>Solidity and TypeScript exports</li></ul><a class="btn small" href="#workbench">Open the workbench</a></article>
      <article class="feat"><h3>Studio</h3><p class="price">$29<small>/team/month</small></p><ul><li>Private rulebooks with version history</li><li>Change review: proof of exactly which inputs a new version decides differently</li><li>Alerts when a guarded contract's circuit is called</li><li>Hosted DeWEB verdict page per circuit</li></ul><div class="tier-cta"><a class="btn small primary" href="#review">Try the change-review preview</a><a class="btn small" href="${waitlistHref('studio')}">Join the waitlist</a></div></article>
      <article><h3>Assurance</h3><p class="price">From $490<small>/policy</small></p><ul><li>Signed equivalence report for auditors and regulators</li><li>Managed tape-out and NAND sourcing</li><li>Policy review by a logic engineer</li><li>Priority support</li></ul><div class="tier-cta"><button class="btn small" id="sample-report">Download a sample report (PDF)</button><a class="btn small" href="${waitlistHref('assurance')}">Join the waitlist</a></div></article>
    </div>
    <p class="fine">The Workbench is the working product today. Studio and Assurance are planned paid tiers; change review above is a working preview of Studio, and the sample report shows what an Assurance report contains.</p>
  </section>
</main>

<footer class="foot">
  <div class="brand">${ICON}<span>Gatewright</span></div>
  <p>Built on TapeOut circuits and processors on X Layer. Read-only unless you sign with your own wallet; Gatewright never holds keys or funds.</p>
  <p class="mono">Factory <a href="${EXPLORER}/address/${FACTORY}" target="_blank" rel="noopener">${FACTORY}</a></p>
</footer>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
`

// ---------------------------------------------------------------- editor
const src = $<HTMLTextAreaElement>('#src')

function highlight(text: string, errLine: number | null): string {
  return text.split('\n').map((line, i) => {
    let h = esc(line)
    const cm = /(#|\/\/).*$/.exec(line)
    let comment = ''
    if (cm) { comment = `<span class="t-c">${esc(cm[0])}</span>`; h = esc(line.slice(0, cm.index)) }
    h = h
      .replace(/(&quot;[^&]*?&quot;|"[^"]*")/g, '<span class="t-s">$1</span>')
      .replace(/^(\s*)(input|output)\b/i, '$1<span class="t-k">$2</span>')
      .replace(/\b(and|or|not|xor)\b/gi, '<span class="t-o">$1</span>')
      .replace(/\b(true|false)\b/gi, '<span class="t-n">$1</span>')
    const body = (h + comment) || ' '
    return `<span class="ln${errLine === i + 1 ? ' bad' : ''}">${body}</span>`
  }).join('\n')
}

function syncEditor() {
  const lines = st.text.split('\n').length
  src.rows = Math.max(lines + 1, 12)
  $('#hl').innerHTML = highlight(st.text, st.error?.line ?? null) + '\n'
  $('#gutter').innerHTML = Array.from({ length: lines }, (_, i) => `<span class="${st.error?.line === i + 1 ? 'bad' : ''}">${i + 1}</span>`).join('')
}

// ---------------------------------------------------------------- compile
let first = true
function recompile() {
  try {
    const p = parsePolicy(st.text)
    const r = compile(p)
    const resized = !st.policy || st.policy.inputs.length !== p.inputs.length
    st.policy = p
    st.result = r
    st.error = null
    if (resized) st.x = 0
    st.x &= (1 << p.inputs.length) - 1
    if (st.fab.s === 'done' || st.fab.s === 'error') st.fab = { s: 'idle' }
  } catch (e) {
    if (e instanceof PolicySyntaxError) st.error = { line: e.detail.line, message: e.detail.message }
    else st.error = { line: 0, message: (e as Error).message }
  }
  syncEditor()
  const err = $('#err')
  err.textContent = st.error ? `Line ${st.error.line}: ${st.error.message}` : ''
  err.classList.toggle('on', !!st.error)
  $('.diepanel').classList.toggle('stale', !!st.error)
  $('#summary').classList.toggle('stale', !!st.error)
  if (st.error) {
    renderFab(); renderExport()
    return
  }
  if (st.result) {
    renderMetrics(); renderCircuit(); renderTry(); renderTable(); renderFab(); renderExport(); renderSummary()
    if (first) { renderSheet(); first = false }
  }
}

let timer = 0
src.addEventListener('input', () => {
  st.text = src.value
  st.template = null
  markTemplate()
  syncEditor()
  clearTimeout(timer)
  timer = window.setTimeout(recompile, 160)
})

// ---------------------------------------------------------------- templates & uses
function markTemplate() {
  document.querySelectorAll<HTMLButtonElement>('#tpls button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === st.template)))
}
$('#tpls').innerHTML = TEMPLATES.map((t) => `<button role="tab" data-t="${t.id}" aria-selected="false"><b>${esc(t.title)}</b><small>${esc(t.who)}</small></button>`).join('')
  + `<button role="tab" data-t="blank" aria-selected="false"><b>Blank rule</b><small>Start from scratch</small></button>`
$('#tpls').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('button[data-t]')
  if (!b) return
  loadText(b.dataset.t === 'blank' ? 'input  a  "first fact"\ninput  b  "second fact"\n\noutput yes = a and not b\n' : TEMPLATES.find((t) => t.id === b.dataset.t)!.text, b.dataset.t!)
})
function loadText(text: string, template: string | null) {
  st.text = text
  st.template = template
  src.value = text
  st.policy = null
  markTemplate()
  recompile()
}

const USE_COPY: Record<string, string> = {
  treasury: 'Multisig signers stop arguing about what the spending policy "really" says. The guard contract refuses any payment the circuit rejects.',
  refund: 'Support teams clear the easy refunds in seconds and send only the risky ones to a person, with a rule customers can inspect.',
  parametric: 'Policyholders see the exact payout condition before they buy. No adjuster can reinterpret it after a bad season.',
  access: 'Compliance can show a regulator, line by line, that sanctioned addresses were never allowed to trade.',
}
$('#usegrid').innerHTML = TEMPLATES.map((t) => {
  const r = compile(parsePolicy(t.text))
  return `<article><p class="who">${esc(t.who)}</p><h3>${esc(t.title)}</h3><p>${USE_COPY[t.id] ?? ''}</p>
  <p class="mono small">${r.netlist.gates.length} NAND gates · ${r.vectorsChecked}/${r.vectorsChecked} inputs verified</p>
  <button class="link" data-load="${t.id}">Load in workbench →</button></article>`
}).join('')
$('#usegrid').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('[data-load]')
  if (!b) return
  loadText(TEMPLATES.find((t) => t.id === b.dataset.load)!.text, b.dataset.load!)
  $('#workbench').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' })
})

// ---------------------------------------------------------------- rule summary (what each verdict depends on)
function renderSummary() {
  const p = st.policy!, r = st.result!
  const n = r.table.length
  const rows = p.outputs.map((o, j) => {
    const yes = r.table.reduce((c, y) => c + ((y >> j) & 1), 0)
    const deps = p.inputs.filter((_, i) => r.table.some((y, x) => ((y >> j) & 1) !== ((r.table[x ^ (1 << i)] >> j) & 1)))
    const unused = p.inputs.length - deps.length
    return `<li><div class="sum-top"><b>${esc(o.name)}</b><span class="mono">YES in ${yes}/${n}</span></div>
      <span class="sum-bar" style="--p:${(yes / n) * 100}%" aria-hidden="true"></span>
      <p>Depends on ${deps.length ? deps.map((d) => `<code>${esc(d.name)}</code>`).join(' ') : 'no facts (constant)'}${unused ? `<span class="mute"> · ignores ${unused}</span>` : ''}</p></li>`
  }).join('')
  $('#summary').innerHTML = `<p class="mini">Decision coverage <span>${p.inputs.length} facts · ${n} cases</span></p><ul>${rows}</ul>`
}

// ---------------------------------------------------------------- metrics + circuit
function renderMetrics() {
  const r = st.result!
  const g = r.netlist.gates.length
  const saved = r.textbookGates ? Math.round((1 - g / r.textbookGates) * 100) : 0
  const label: Record<string, string> = { direct: 'Direct', 'sum-of-products': 'Sum of products', 'product-of-sums': 'Product of sums', mixed: 'Mixed' }
  $('#metrics').innerHTML = `
    <div class="m"><span class="k">NAND gates</span><span class="v">${g}</span></div>
    <div class="m"><span class="k">vs textbook</span><span class="v">${saved > 0 ? '−' + saved + '%' : '0%'}</span><span class="bar" style="--p:${r.textbookGates ? Math.min(100, (g / r.textbookGates) * 100) : 100}%" title="${g} of ${r.textbookGates} gates"></span></div>
    <div class="m"><span class="k">Depth</span><span class="v">${r.depth}</span></div>
    <div class="m ok"><span class="k">Verified</span><span class="v">${r.vectorsChecked}/${r.vectorsChecked}</span></div>
    <p class="strat">Best form: <b>${label[r.strategy]}</b>. Tried ${r.candidates.map((c) => `${label[c.strategy].toLowerCase()} ${c.gates}`).join(' · ')}. Textbook mapping: ${r.textbookGates}.</p>`
}

function renderCircuit() {
  const r = st.result!, p = st.policy!
  const box = $('#dieview')
  box.innerHTML = renderDie(r.netlist, r.levels, p.inputs.map((i) => i.name), p.outputs.map((o) => o.name))
  box.classList.remove('drawn')
  void box.offsetWidth
  box.classList.add('drawn')
  paint()
}

function paint() {
  const r = st.result
  if (!r) return
  const values = simulateWires(r.netlist, st.x)
  const svg = $('#dieview svg')
  if (svg) paintDie(svg, values)
}

function renderTry() {
  const p = st.policy!, r = st.result!
  $('#facts').innerHTML = `<p class="mini">Facts <span>tap to flip</span></p>` + p.inputs.map((inp, i) => {
    const on = (st.x >> i) & 1
    return `<button class="fact" role="switch" aria-checked="${on ? 'true' : 'false'}" data-i="${i}"><i></i><span><b>${esc(inp.name)}</b>${inp.note ? `<small>${esc(inp.note)}</small>` : ''}</span></button>`
  }).join('')
  renderVerdicts()
  void r
}
const openVerdicts = new Set<string>()
function renderVerdicts() {
  const p = st.policy!, r = st.result!
  const y = r.table[st.x]
  $('#verdicts').innerHTML = `<p class="mini">Verdicts <span>input ${st.x.toString(2).padStart(p.inputs.length, '0').split('').reverse().join('')}</span></p>` + p.outputs.map((o, j) => {
    const on = (y >> j) & 1
    const open = openVerdicts.has(o.name)
    return `<button type="button" class="verdict ${on ? 'yes' : 'no'}${open ? ' open' : ''}" data-v="${esc(o.name)}" aria-expanded="${open}" title="${open ? 'Collapse' : 'Show the full rule'}"><span class="vv">${on ? 'YES' : 'NO'}</span><span><b>${esc(o.name)}</b><small class="mono">${esc(o.source)}</small>${o.note ? `<small class="vnote">${esc(o.note)}</small>` : ''}</span></button>`
  }).join('')
}
function setX(x: number) {
  st.x = x
  document.querySelectorAll<HTMLButtonElement>('#facts .fact').forEach((b) => b.setAttribute('aria-checked', String(((x >> Number(b.dataset.i)) & 1) === 1)))
  renderVerdicts()
  paint()
  document.querySelectorAll('#tableview tr.cur').forEach((tr) => tr.classList.remove('cur'))
  $(`#tableview tr[data-x="${x}"]`)?.classList.add('cur')
}
$('#verdicts').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('.verdict')
  if (!b) return
  const name = b.dataset.v!
  if (openVerdicts.has(name)) openVerdicts.delete(name); else openVerdicts.add(name)
  b.classList.toggle('open', openVerdicts.has(name))
  b.setAttribute('aria-expanded', String(openVerdicts.has(name)))
})
$('#facts').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('.fact')
  if (b) setX(st.x ^ (1 << Number(b.dataset.i)))
})
$('#dieview').addEventListener('click', (e) => {
  const t = (e.target as Element).closest<SVGGElement>('[data-in]')
  if (t) setX(st.x ^ (1 << Number(t.dataset.in)))
})
$('#dieview').addEventListener('keydown', (e) => {
  const t = (e.target as Element).closest<SVGGElement>('[data-in]')
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setX(st.x ^ (1 << Number(t.dataset.in))) }
})

const TABLE_MAX = 256
function renderTable() {
  const p = st.policy!, r = st.result!
  const n = r.table.length
  const shown = Math.min(n, TABLE_MAX)
  const head = p.outputs.map((o, j) => `<th scope="col" class="o${j === p.outputs.length - 1 ? ' last' : ''}" title="${esc(o.name)}"><span>${esc(o.name)}</span></th>`).join('') + p.inputs.map((i) => `<th scope="col" title="${esc(i.name)}"><span>${esc(i.name)}</span></th>`).join('')
  let rows = ''
  for (let x = 0; x < shown; x++) {
    const y = r.table[x]
    rows += `<tr data-x="${x}"${x === st.x ? ' class="cur"' : ''}>${p.outputs.map((_, j) => `<td class="o b${(y >> j) & 1}${j === p.outputs.length - 1 ? ' last' : ''}">${(y >> j) & 1}</td>`).join('')}${p.inputs.map((_, i) => `<td>${(x >> i) & 1}</td>`).join('')}</tr>`
  }
  $('#tableview').innerHTML = `<div class="tscroll"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>${n > shown ? `<p class="mini">Showing ${shown} of ${n} rows. All ${n} were verified.</p>` : ''}`
}
$('#tableview').addEventListener('click', (e) => {
  const tr = (e.target as Element).closest<HTMLTableRowElement>('tr[data-x]')
  if (tr) setX(Number(tr.dataset.x))
})
function setView(v: 'die' | 'table') {
  st.view = v
  $('#v-die').setAttribute('aria-selected', String(v === 'die'))
  $('#v-table').setAttribute('aria-selected', String(v === 'table'))
  $('#dieview').hidden = v !== 'die'
  $('#tableview').hidden = v !== 'table'
}
$('#v-die').addEventListener('click', () => setView('die'))
$('#v-table').addEventListener('click', () => setView('table'))

// ---------------------------------------------------------------- hero spec sheet
function renderSheet() {
  const t = TEMPLATES[0]
  const p = parsePolicy(t.text)
  const r = compile(p)
  let hsh = 2166136261
  for (let i = 0; i < r.hex.length; i++) hsh = Math.imul(hsh ^ r.hex.charCodeAt(i), 16777619) >>> 0
  $('#sheet-id').textContent = 'GW-' + hsh.toString(16).toUpperCase().padStart(8, '0').slice(0, 6)
  $('#sheet-die').innerHTML = renderDie(r.netlist, r.levels, p.inputs.map((i) => i.name), p.outputs.map((o) => o.name), false)
  $('#sheet-die').classList.add('drawn')
  $('#sheet-dl').innerHTML = `
    <div><dt>Rule</dt><dd>${esc(t.title)}</dd></div>
    <div><dt>Facts → verdicts</dt><dd>${p.inputs.length} → ${p.outputs.length}</dd></div>
    <div><dt>NAND gates</dt><dd>${r.netlist.gates.length} <s>${r.textbookGates}</s></dd></div>
    <div><dt>Inputs verified</dt><dd>${r.vectorsChecked}/${r.vectorsChecked}</dd></div>`
  // gently cycle the facts so the sheet shows signals moving
  const svg = $('#sheet-die svg')
  let x = 0
  const tick = () => { x = (x * 5 + 7) % r.table.length; if (svg) paintDie(svg, simulateWires(r.netlist, x)) }
  tick()
  if (!reduced()) window.setInterval(tick, 1600)
}

// ---------------------------------------------------------------- fab
function renderFab() {
  const r = st.result
  const box = $('#fab')
  if (st.error) {
    box.innerHTML = `<div class="locked"><p class="mini">Locked</p><p>Fix line ${st.error.line} first. Nothing can be rehearsed or taped out while the rule does not compile.</p></div>`
    return
  }
  if (!r) return
  const g = r.netlist.gates.length
  const cpu = st.cpu
  const cost = cpu ? tapeoutCost(cpu, g, st.have) : null
  const fab = st.fab
  let body = `
  <label class="cpu">TapeOut CPU
    <span class="row"><input id="cpuidx" inputmode="numeric" value="${st.cpuIndex}" aria-describedby="cpuinfo" /><button class="btn small" id="cpuload">Load</button></span>
  </label>
  <p class="cpuinfo" id="cpuinfo">${cpu ? `<b>“${esc(cpu.name)}”</b> · <a href="${EXPLORER}/address/${cpu.address}" target="_blank" rel="noopener">${short(cpu.address)}</a> · ${cpu.nextId} circuits so far` : st.cpuErr ? `<span class="bad">${esc(st.cpuErr)}</span>` : '<span class="skel">Reading CPU from X Layer…</span>'}</p>
  <dl class="bill">
    <div><dt>${cost ? `${cost.need} NAND × ${okb(cpu!.mintPrice, 8)} OKB` : `${g} NAND transistors`}</dt><dd>${cost ? okb(cost.need * cpu!.mintPrice, 8) : '…'}</dd></div>
    <div><dt>Transistor protocol fee</dt><dd>${cost ? (cost.need ? okb(cpu!.protocolFee) : '0 (already held)') : '…'}</dd></div>
    <div><dt>Tape-out fee</dt><dd>${cpu ? okb(cpu.tapeoutFee) : '…'}</dd></div>
    <div class="tot"><dt>Total, plus gas</dt><dd>${cost ? okb(cost.total) + ' OKB' : '…'}</dd></div>
  </dl>
  ${r.textbookGates > g && cpu ? `<p class="saving">Minimising saved ${r.textbookGates - g} transistors (${okb(BigInt(r.textbookGates - g) * cpu.mintPrice, 8)} OKB) versus a textbook mapping.</p>` : ''}`

  if (fab.s === 'done') {
    const name = `${fab.circuitId}.2.${fab.cpu.index}.tape`
    body += `<div class="minted">
      <p class="mini">Taped out</p>
      <p class="cid">Circuit <b>#${fab.circuitId}</b> on CPU ${fab.cpu.index}</p>
      <p class="mono small">${name} · <a href="${EXPLORER}/tx/${fab.hash}" target="_blank" rel="noopener">view transaction</a></p>
      <p class="proof ${fab.proof}">${fab.proof === 'running' ? `Re-reading the live circuit with eval()… ${fab.done ?? 0}/${fab.total ?? r.table.length}` : fab.proof === 'pass' ? `On-chain eval() matches all ${r.table.length} inputs.` : fab.proof === 'fail' ? 'The live circuit differs from the rule. Do not use it.' : `${esc(fab.msg ?? 'Proof could not run')} The circuit is taped out; only the read-back failed.`}</p>
      ${fab.proof === 'error' || fab.proof === 'fail' ? '<button class="btn small" id="reprove">Re-read from chain</button>' : ''}
    </div>`
  } else {
    const rh = st.rehearsal
    const fresh = (rh.s === 'ok' || rh.s === 'err') && rh.hex === r.hex
    body += `<div class="rehearse">
      <button class="btn wide" id="rehearse" ${!cpu || rh.s === 'busy' ? 'disabled' : ''} aria-busy="${rh.s === 'busy'}">${rh.s === 'busy' ? '<i class="spin"></i>Asking the processor…' : 'Rehearse on mainnet · free'}</button>
      ${fresh && rh.s === 'ok' ? `<p class="proof pass">CPU ${st.cpuIndex}'s live processor accepts this netlist. A real tape-out now would become circuit <b>#${rh.id}</b>.</p>` : ''}
      ${fresh && rh.s === 'err' ? `<p class="proof fail">The processor rejected it: ${esc(rh.msg)}</p>` : ''}
      ${!fresh ? `<p class="fine">Runs the real <code>tapeout()</code> through <code>eth_call</code> with a simulated sender. Nothing is signed or sent.</p>` : ''}
    </div>`
    const busy = fab.s === 'busy'
    const label = !injected() ? 'Install a wallet to tape out' : !st.account ? 'Connect wallet' : busy ? fab.label : `Tape out ${g} gates`
    body += `<button class="btn primary wide" id="fabgo" ${busy || !cpu || !injected() ? 'disabled' : ''} aria-busy="${busy}">${busy ? '<i class="spin"></i>' : ''}${esc(label)}</button>
    ${busy && fab.hash ? `<p class="mono small">Sent: <a href="${EXPLORER}/tx/${fab.hash}" target="_blank" rel="noopener">${short(fab.hash)}</a></p>` : ''}
    ${fab.s === 'error' ? `<p class="bad small">${esc(fab.msg)}</p>` : ''}
    <p class="fine">${st.account ? `Signed by ${short(st.account)} · holds ${st.have} NAND` : 'Your wallet signs and pays. Gatewright never sees a key. The netlist was verified against all ' + r.table.length + ' inputs before this button unlocked.'}</p>`
  }
  box.innerHTML = body
}

$('#fab').addEventListener('click', async (e) => {
  const t = e.target as Element
  if (t.closest('#cpuload')) { const v = Number(($('#cpuidx') as HTMLInputElement).value); if (Number.isInteger(v) && v >= 0) loadCpu(v); else toast('CPU index must be a whole number'); return }
  if (t.closest('#rehearse')) {
    const r = st.result!, p = st.policy!, cpu = st.cpu!
    st.rehearsal = { s: 'busy' }
    renderFab()
    try {
      const id = await rehearseTapeout(cpu, r.hex, p.inputs.length, p.outputs.length)
      st.rehearsal = { s: 'ok', id, hex: r.hex }
    } catch (err) {
      st.rehearsal = { s: 'err', msg: (err as { shortMessage?: string }).shortMessage ?? (err as Error).message, hex: r.hex }
    }
    renderFab()
    return
  }
  if (t.closest('#reprove')) { await proveMinted(); return }
  if (!t.closest('#fabgo')) return
  try {
    if (!st.account) {
      st.account = await connectWallet()
      if (st.cpu) st.have = await nandBalance(st.cpu, st.account)
      renderFab()
      return
    }
    const r = st.result!, p = st.policy!, cpu = st.cpu!
    st.fab = { s: 'busy', label: 'Confirm in your wallet…' }
    renderFab()
    const { circuitId, hash } = await tapeout(cpu, st.account, r.hex, p.inputs.length, p.outputs.length, r.netlist.gates.length, (s) => {
      if (s.kind === 'mint') st.fab = { s: 'busy', label: s.hash ? `Minting ${s.need} NAND…` : `Approve minting ${s.need} NAND`, hash: s.hash }
      if (s.kind === 'tapeout') st.fab = { s: 'busy', label: s.hash ? 'Taping out…' : 'Approve tapeout()', hash: s.hash }
      renderFab()
    })
    st.fab = { s: 'done', circuitId, hash, cpu, proof: 'running', done: 0, total: r.table.length }
    renderFab(); renderExport()
    await proveMinted()
    renderFab()
  } catch (err) {
    const msg = (err as { shortMessage?: string }).shortMessage ?? (err as Error).message
    if (st.fab.s === 'done') { st.fab.proof = 'error'; st.fab.msg = msg } else st.fab = { s: 'error', msg }
    renderFab()
  }
})

async function proveMinted() {
  const fab = st.fab
  if (fab.s !== 'done' || !st.result || !st.policy) return
  const r = st.result, p = st.policy
  fab.proof = 'running'; fab.done = 0; fab.total = r.table.length; fab.msg = undefined
  renderFab()
  try {
    const rows = await evalAll(fab.cpu.address, fab.circuitId, p.inputs.length, p.outputs.length, (d, n) => {
      fab.done = d; fab.total = n
      const el = $('#fab .proof'); if (el) el.textContent = `Re-reading the live circuit with eval()… ${d}/${n}`
    })
    fab.proof = rows.every((y, x) => y === r.table[x]) ? 'pass' : 'fail'
  } catch (err) {
    fab.proof = 'error'
    fab.msg = (err as { shortMessage?: string }).shortMessage ?? (err as Error).message
  }
  renderFab()
}

async function loadCpu(index: number) {
  st.cpuIndex = index
  st.cpu = null
  st.cpuErr = ''
  renderFab()
  try {
    if (st.cpus && index >= st.cpus) throw new Error(`X Layer has CPUs 0–${st.cpus - 1}`)
    st.cpu = await cpuInfo(index)
    if (st.account) st.have = await nandBalance(st.cpu, st.account)
  } catch (e) {
    st.cpuErr = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message
  }
  renderFab()
  renderExport()
  renderTicker()
}

// ---------------------------------------------------------------- exports
function renderExport() {
  if (st.error) { $('#exportcode').textContent = `// Waiting for the rule to compile (line ${st.error.line}: ${st.error.message})`; return }
  const r = st.result, p = st.policy
  if (!r || !p) return
  const done = st.fab.s === 'done' ? st.fab : null
  const target = {
    processor: done ? done.cpu.address : st.cpu?.address ?? '0x0000000000000000000000000000000000000000',
    circuitId: done ? done.circuitId.toString() : '0 /* set after tape-out */',
    cpuIndex: done ? done.cpu.index : st.cpuIndex,
  }
  let code = ''
  if (st.exportTab === 'sol') code = solidityGuard(p, target, r.netlist.gates.length)
  if (st.exportTab === 'ts') code = viemSnippet(p, { ...target, circuitId: done ? done.circuitId.toString() : '0 /* set after tape-out */' })
  if (st.exportTab === 'hex') code = `// tapeout(netlist, nIn = ${p.inputs.length}, nOut = ${p.outputs.length})  — ${r.netlist.gates.length} NAND records, 7 bytes each\n${r.hex}`
  $('#exportcode').textContent = code
}
document.querySelectorAll<HTMLButtonElement>('.exports [data-x]').forEach((b) => b.addEventListener('click', () => {
  st.exportTab = b.dataset.x as typeof st.exportTab
  document.querySelectorAll('.exports [data-x]').forEach((o) => o.setAttribute('aria-selected', String(o === b)))
  renderExport()
}))
$('#copy').addEventListener('click', () => copy($('#exportcode').textContent ?? '', 'Copied to clipboard'))
function insertLine(kind: 'fact' | 'verdict') {
  const lines = st.text.split('\n')
  const names = new Set((st.text.match(/^\s*(?:input|output)\s+([A-Za-z_][A-Za-z0-9_]*)/gim) ?? []).map((l) => l.trim().split(/\s+/)[1]))
  const base = kind === 'fact' ? 'new_fact' : 'new_verdict'
  let k = 1
  while (names.has(`${base}_${k}`)) k++
  const name = `${base}_${k}`
  const inputCount = st.policy?.inputs.length ?? lines.filter((l) => /^\s*input\b/i.test(l)).length
  if (kind === 'fact' && inputCount >= MAX_INPUTS) { toast(`A circuit can have at most ${MAX_INPUTS} facts`); return }
  let at: number, line: string
  if (kind === 'fact') {
    const lastInput = lines.reduce((acc, l, i) => (/^\s*input\b/i.test(l) ? i : acc), -1)
    at = lastInput + 1
    line = `input  ${name}  "Describe this yes/no fact"`
  } else {
    let last = lines.length
    while (last > 0 && !lines[last - 1].trim()) last--
    at = last
    const firstFact = st.policy?.inputs[0]?.name ?? 'a'
    line = `output ${name} = ${firstFact}`
  }
  lines.splice(at, 0, line)
  st.text = lines.join('\n')
  src.value = st.text
  st.template = null
  markTemplate()
  recompile()
  const start = lines.slice(0, at).join('\n').length + (at ? 1 : 0) + line.indexOf(name)
  src.focus()
  src.setSelectionRange(start, start + name.length)
  toast(kind === 'fact' ? 'Fact added. Type its name, then use it in a verdict.' : 'Verdict added. Type its name, then write the rule after "=".')
}
$('#add-fact').addEventListener('click', () => insertLine('fact'))
$('#add-verdict').addEventListener('click', () => insertLine('verdict'))

$('#share').addEventListener('click', () => {
  const url = `${location.origin}${location.pathname}#p=${encodeShare(st.text)}`
  history.replaceState(null, '', url)
  copy(url, 'Share link copied. The rule travels in the link only.')
})
async function copy(text: string, msg: string) {
  try { await navigator.clipboard.writeText(text); toast(msg) } catch { toast('Copy failed: select the text and copy manually') }
}
let toastT = 0
function toast(msg: string) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.add('on')
  clearTimeout(toastT)
  toastT = window.setTimeout(() => t.classList.remove('on'), 2600)
}

// ---------------------------------------------------------------- prove
let proveAbort: AbortController | null = null
$('#proveform').addEventListener('click', (e) => {
  const c = (e.target as Element).closest<HTMLButtonElement>('.chip')
  if (!c) return
  ;($('#p-cpu') as HTMLInputElement).value = c.dataset.cpu!
  ;($('#p-id') as HTMLInputElement).value = c.dataset.id!
  $<HTMLFormElement>('#proveform').requestSubmit()
})
$('#proveform').addEventListener('submit', async (e) => {
  e.preventDefault()
  const cpuIdx = Number(($('#p-cpu') as HTMLInputElement).value)
  const idRaw = ($('#p-id') as HTMLInputElement).value.trim()
  const out = $('#proveout')
  if (!Number.isInteger(cpuIdx) || cpuIdx < 0 || !/^\d+$/.test(idRaw)) {
    out.innerHTML = `<p class="bad panel pad">Enter a CPU index and a circuit ID as whole numbers.</p>`
    return
  }
  proveAbort?.abort()
  proveAbort = new AbortController()
  const signal = proveAbort.signal
  const id = BigInt(idRaw)
  const go = $<HTMLButtonElement>('#p-go')
  go.disabled = true
  out.innerHTML = `<div class="panel pad"><p class="skel">Reading CPU ${cpuIdx}, circuit #${id} from X Layer…</p></div>`
  try {
    const cpu = await cpuInfo(cpuIdx)
    let info: CircuitInfo
    try { info = await circuitInfo(cpu.address, id) } catch { throw new Error(`CPU ${cpuIdx} (“${cpu.name}”) has no circuit #${id}. It has IDs 1–${cpu.nextId}.`) }
    const head = `<div class="cinfo">
      <div><span class="k">Circuit</span><span class="v">#${id} on CPU ${cpuIdx}</span></div>
      <div><span class="k">Processor</span><span class="v"><a href="${EXPLORER}/address/${cpu.address}" target="_blank" rel="noopener">${short(cpu.address)}</a></span></div>
      <div><span class="k">Owner</span><span class="v"><a href="${EXPLORER}/address/${info.owner}" target="_blank" rel="noopener">${short(info.owner)}</a></span></div>
      <div><span class="k">Shape</span><span class="v">${info.nIn} in → ${info.nOut} out</span></div>
      <div><span class="k">Gates</span><span class="v">${info.gateCount}${info.nState ? ` · ${info.nState} latches` : ''}</span></div>
    </div>`
    if (info.nState) { out.innerHTML = `<div class="panel pad">${head}<p class="note">This circuit keeps state in latches, so the processor's eval() does not run it. Gatewright proves combinational circuits only.</p></div>`; return }
    if (info.nIn > 12) { out.innerHTML = `<div class="panel pad">${head}<p class="note">${info.nIn} inputs is ${2 ** info.nIn} eval() calls. Gatewright proves circuits with up to 12 inputs.</p></div>`; return }
    out.innerHTML = `<div class="panel pad">${head}<div class="prog"><span id="pbar" style="--p:0%"></span></div><p class="mini" id="ptxt">Calling eval() for 0/${1 << info.nIn} inputs…</p></div>`
    const rows = await evalAll(cpu.address, id, info.nIn, info.nOut, (d, n) => {
      $('#pbar')?.style.setProperty('--p', `${(d / n) * 100}%`)
      const t = $('#ptxt'); if (t) t.textContent = `Calling eval() for ${d}/${n} inputs…`
    }, signal)
    const p = st.policy, r = st.result
    let verdict = ''
    if (p && r && p.inputs.length === info.nIn && p.outputs.length === info.nOut) {
      const diffs = rows.map((y, x) => ({ x, y, want: r.table[x] })).filter((d) => d.y !== d.want)
      verdict = diffs.length === 0
        ? `<div class="verdictbar pass"><b>Equivalent.</b> Circuit #${id} decides exactly like your rule on all ${rows.length} inputs.</div>`
        : `<div class="verdictbar fail"><b>Not equivalent.</b> ${diffs.length} of ${rows.length} inputs differ from your rule.</div>
           <table class="diff"><thead><tr><th>Facts</th><th>Chain says</th><th>Your rule says</th></tr></thead><tbody>${diffs.slice(0, 8).map((d) => `<tr><td class="mono">${p.inputs.map((inp, i) => ((d.x >> i) & 1 ? esc(inp.name) : `<s>${esc(inp.name)}</s>`)).join(' ')}</td><td class="mono">${bits(d.y, info.nOut)}</td><td class="mono">${bits(d.want, info.nOut)}</td></tr>`).join('')}</tbody></table>
           ${diffs.length > 8 ? `<p class="mini">…and ${diffs.length - 8} more.</p>` : ''}`
    } else {
      verdict = `<div class="verdictbar neutral">Your workbench rule has ${p?.inputs.length ?? '?'} inputs and ${p?.outputs.length ?? '?'} outputs; this circuit has ${info.nIn} and ${info.nOut}, so there is nothing to compare. Decompile it to read what it does.</div>`
    }
    const tt = `<div class="tscroll small"><table><thead><tr>${Array.from({ length: info.nIn }, (_, i) => `<th>in${i}</th>`).join('')}${Array.from({ length: info.nOut }, (_, j) => `<th class="o">out${j}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 64).map((y, x) => `<tr>${Array.from({ length: info.nIn }, (_, i) => `<td>${(x >> i) & 1}</td>`).join('')}${Array.from({ length: info.nOut }, (_, j) => `<td class="o b${(y >> j) & 1}">${(y >> j) & 1}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    out.innerHTML = `<div class="panel pad">${head}${verdict}
      <div class="provegrid"><div><p class="mini">Truth table read from chain (${rows.length} eval() calls${rows.length > 64 ? ', first 64 shown' : ''})</p>${tt}</div>
      <div class="decomp"><p class="mini">What it does</p><pre class="codeblock">${esc(decompile(info.nIn, info.nOut, rows, `circuit #${id} on CPU ${cpuIdx}`))}</pre><button class="btn small" id="decomp">Open in workbench</button></div></div></div>`
    $('#decomp').addEventListener('click', () => {
      loadText(decompile(info.nIn, info.nOut, rows, `circuit #${id} on CPU ${cpuIdx}`), null)
      $('#workbench').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' })
      toast('Decompiled circuit loaded. Rename the facts to give them meaning.')
      window.setTimeout(() => $<HTMLFormElement>('#proveform').requestSubmit(), 400)
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') return
    const msg = (err as { shortMessage?: string }).shortMessage ?? (err as Error).message
    out.innerHTML = `<div class="panel pad"><p class="bad">${esc(msg)}</p><p class="mini">Public X Layer RPCs occasionally rate-limit. Try again in a few seconds.</p></div>`
  } finally {
    go.disabled = false
  }
})
const bits = (y: number, n: number) => Array.from({ length: n }, (_, j) => (y >> j) & 1).join('')

// ---------------------------------------------------------------- chain ticker
function renderTicker() {
  const set = (id: string, v: string) => { const el = $(id); el.textContent = v; el.classList.remove('skel') }
  if (st.chainErr && !st.cpus) {
    ;['#t-cpus', '#t-fee', '#t-nand', '#t-block'].forEach((i) => set(i, 'unavailable'))
    $('#chainchip').className = 'chainchip down'
    $('#chainchip span').textContent = 'X Layer RPC unreachable'
    return
  }
  if (st.cpus) set('#t-cpus', st.cpus.toLocaleString())
  if (st.cpu) { set('#t-fee', okb(st.cpu.tapeoutFee) + ' OKB'); set('#t-nand', okb(st.cpu.mintPrice, 8) + ' OKB') }
  if (st.block) set('#t-block', '#' + st.block.toLocaleString())
  if (st.cpus) {
    $('#chainchip').className = 'chainchip live'
    $('#chainchip span').innerHTML = `X Layer live<span class="cc-b"> · block ${st.block.toLocaleString()}</span>`
    $('#t-src').innerHTML = `Read live from the TapeOut factory <a href="${EXPLORER}/address/${FACTORY}" target="_blank" rel="noopener">${short(FACTORY)}</a> on X Layer at ${st.chainAt}. Fees shown for CPU ${st.cpuIndex}.`
  }
}
async function refreshChain() {
  try {
    const [n, b] = await Promise.all([cpuCount(), pub().getBlockNumber()])
    st.cpus = n; st.block = b; st.chainErr = ''
    st.chainAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch (e) {
    st.chainErr = (e as Error).message
  }
  renderTicker()
}


// ---------------------------------------------------------------- change review
const CR_EXAMPLE_B = TEMPLATES[0].text
  .replace('# Treasury spend guard: who may move funds, and when a human must look.', '# Proposed: let the CFO alone approve large payments, to speed things up.')
  .replace('(cfo_signed and ceo_signed and cooldown_passed)', 'cfo_signed')
  .replace('over_limit and not (cfo_signed and ceo_signed)', 'over_limit and not cfo_signed')
const cr = { a: TEMPLATES[0].text, b: CR_EXAMPLE_B, report: '', diff: null as PolicyDiff | null }
function crEditor(key: 'a' | 'b') {
  const ed = $(`[data-ed="${key}"]`)
  const ta = $<HTMLTextAreaElement>('textarea', ed)
  const hl = $('pre', ed)
  const sync = (errLine: number | null) => { hl.innerHTML = highlight(ta.value, errLine) + '\n' }
  ta.value = cr[key]
  sync(null)
  let t = 0
  ta.addEventListener('input', () => { cr[key] = ta.value; sync(null); clearTimeout(t); t = window.setTimeout(runReview, 180) })
  return { set(v: string) { ta.value = v; cr[key] = v; sync(null) }, sync }
}
const edA = crEditor('a'), edB = crEditor('b')
function parseSide(key: 'a' | 'b', ed: ReturnType<typeof crEditor>): Policy | null {
  const err = $(`[data-err="${key}"]`)
  try {
    const p = parsePolicy(cr[key]); ed.sync(null); err.textContent = ''; err.classList.remove('on'); return p
  } catch (e) {
    const d = e instanceof PolicySyntaxError ? e.detail : { line: 0, message: (e as Error).message }
    ed.sync(d.line); err.textContent = `Line ${d.line}: ${d.message}`; err.classList.add('on'); return null
  }
}
function runReview() {
  const a = parseSide('a', edA), b = parseSide('b', edB)
  const out = $('#crout')
  cr.diff = null
  if (!a || !b) { out.innerHTML = `<p class="note">Fix the highlighted line to see the comparison.</p>`; return }
  let d: PolicyDiff
  try { d = diffPolicies(a, b) } catch (e) { out.innerHTML = `<p class="note">${esc((e as Error).message)}</p>`; return }
  cr.report = reportMarkdown(d, cr.a, cr.b)
  cr.diff = d
  const pct = d.cases ? Math.round((d.changedCases / d.cases) * 100) : 0
  const when = (list: string[] | null, n: number) => list === null ? `<p class="mini">${n} situations (too many facts to summarise)</p>` : `<ul class="when">${list.map((w) => `<li><code>${esc(w)}</code></li>`).join('')}</ul>`
  const rows = d.outputs.map((o) => {
    if (o.status === 'added' || o.status === 'removed') return `<article class="cr-o ${o.status}"><header><b>${esc(o.name)}</b><span class="pill">${o.status === 'added' ? 'New verdict' : 'Verdict removed'}</span></header></article>`
    if (o.status === 'same') return `<article class="cr-o same"><header><b>${esc(o.name)}</b><span class="pill ok">Unchanged in all ${d.cases} situations</span></header></article>`
    return `<article class="cr-o changed"><header><b>${esc(o.name)}</b><span class="pill warn">${o.newlyYes.length + o.newlyNo.length} situations change</span></header>
      ${o.newlyYes.length ? `<div class="dir yes"><p><span class="vv">NO → YES</span> in ${o.newlyYes.length} situation${o.newlyYes.length > 1 ? 's' : ''}, when:</p>${when(o.yesWhen, o.newlyYes.length)}</div>` : ''}
      ${o.newlyNo.length ? `<div class="dir no"><p><span class="vv">YES → NO</span> in ${o.newlyNo.length} situation${o.newlyNo.length > 1 ? 's' : ''}, when:</p>${when(o.noWhen, o.newlyNo.length)}</div>` : ''}
    </article>`
  }).join('')
  out.innerHTML = `<div class="cr-head">
      <div><span class="k">Situations compared</span><span class="v">${d.cases}</span></div>
      <div><span class="k">Decided differently</span><span class="v ${d.changedCases ? 'warnv' : 'okv'}">${d.changedCases}<small> · ${pct}%</small></span></div>
      <div><span class="k">Circuit size</span><span class="v">${d.gatesBefore} → ${d.gatesAfter}<small> NAND</small></span></div>
      <div class="acts"><button class="btn small" id="cr-pdf">Download PDF report</button><button class="link" id="cr-copy">Copy as Markdown</button><button class="btn small primary" id="cr-ship">Open proposed in workbench</button></div>
    </div>
    ${d.addedFacts.length || d.removedFacts.length ? `<p class="facts-delta">${d.addedFacts.length ? `New facts: ${d.addedFacts.map((f) => `<code>${esc(f)}</code>`).join(' ')}` : ''} ${d.removedFacts.length ? `Dropped facts: ${d.removedFacts.map((f) => `<code>${esc(f)}</code>`).join(' ')}` : ''}</p>` : ''}
    <div class="cr-list">${rows}</div>`
}
$('#crout').addEventListener('click', (e) => {
  const t = e.target as Element
  if (t.closest('#cr-copy')) copy(cr.report, 'Change report copied as Markdown')
  if (t.closest('#cr-pdf')) downloadReport(t.closest('#cr-pdf') as HTMLButtonElement, false)
  if (t.closest('#cr-ship')) { loadText(cr.b, null); $('#workbench').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' }); toast('Proposed version loaded. Rehearse it, then tape it out.') }
})
$('#cr-load').addEventListener('click', () => { edA.set(st.text); runReview(); toast('Workbench rule set as the current version') })
$('#cr-reset').addEventListener('click', () => { edA.set(TEMPLATES[0].text); edB.set(CR_EXAMPLE_B); runReview() })
async function downloadReport(btn: HTMLButtonElement, sample: boolean) {
  if (sample) { edA.set(TEMPLATES[0].text); edB.set(CR_EXAMPLE_B) }
  runReview()
  if (!cr.diff) { toast('Fix the rule first: both versions must compile'); return }
  const label = btn.textContent
  btn.disabled = true
  btn.innerHTML = '<i class="spin"></i>Building PDF…'
  try {
    let onchain: OnchainCheck | null = null
    if (sample) {
      // The sample's current version is taped out on mainnet as circuit #12 on CPU 12: prove it live.
      btn.innerHTML = '<i class="spin"></i>Checking circuit #12 on X Layer…'
      try {
        const cpu = st.cpu?.index === 12 ? st.cpu : await cpuInfo(12)
        const policy = parsePolicy(cr.a)
        const table = compile(policy).table
        const [rows, block] = await Promise.all([evalAll(cpu.address, LIVE_CIRCUIT, policy.inputs.length, policy.outputs.length), pub().getBlockNumber()])
        onchain = { cpuIndex: 12, processor: cpu.address, circuitId: LIVE_CIRCUIT.toString(), matched: rows.filter((y, x) => y === table[x]).length, total: table.length, block: block.toString() }
      } catch { onchain = null } // report still builds; the on-chain box is simply omitted
      btn.innerHTML = '<i class="spin"></i>Building PDF…'
    }
    const blob = await changeReviewPdf(cr.diff, cr.a, cr.b, { sample, onchain })
    const day = new Date().toISOString().slice(0, 10)
    downloadBlob(blob, `gatewright-change-review-${sample ? 'sample-' : ''}${day}.pdf`)
    toast(`PDF downloaded (${Math.max(1, Math.round(blob.size / 1024))} KB)`)
  } catch (e) {
    toast('Could not build the PDF: ' + (e as Error).message)
  } finally {
    const b = sample ? $<HTMLButtonElement>('#sample-report') : $<HTMLButtonElement>('#cr-pdf')
    if (b) { b.disabled = false; b.textContent = label }
  }
}
$('#sample-report').addEventListener('click', (e) => downloadReport(e.currentTarget as HTMLButtonElement, true))
runReview()

// ---------------------------------------------------------------- boot
const hash = new URLSearchParams(location.hash.slice(1)).get('p')
if (hash) {
  try { st.text = decodeShare(hash); st.template = null } catch { /* ignore bad links */ }
}
src.value = st.text
markTemplate()
recompile()
refreshChain().then(() => loadCpu(st.cpuIndex))
window.setInterval(() => { if (!document.hidden) pub().getBlockNumber().then((b) => { st.block = b; renderTicker() }).catch(() => {}) }, 12_000)
