import './styles.css'
import './waitlist.css'
import { appHref } from './core/links'
import { ROLES, type Role, type Tier } from './core/waitlist'

const ICON = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="currentColor"/><path d="M13 14h17a18 18 0 0 1 0 36H13z" fill="var(--paper)"/><circle cx="53" cy="32" r="4.6" fill="none" stroke="var(--sig)" stroke-width="3.6"/><path d="M13 21h6M13 26.5h3.5M13 32h8.5M13 37.5h3.5M13 43h6" stroke="currentColor" stroke-width="2.4"/></svg>`
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T

const ROLE_LABEL: Record<Role, string> = {
  dao: 'DAO or treasury team', store: 'Online store or marketplace', insurer: 'Insurer or co-op',
  exchange: 'Exchange or token issuer', builder: 'TapeOut builder', other: 'Something else',
}
const params = new URLSearchParams(location.search)
const initialTier: Tier = params.get('tier') === 'assurance' ? 'assurance' : params.get('tier') === 'studio' ? 'studio' : 'either'

$('#app').innerHTML = `
<header class="top">
  <a class="brand" href="${appHref()}" aria-label="Gatewright home">${ICON}<span>Gatewright</span></a>
  <nav aria-label="Sections"><a href="${appHref('#workbench')}">Workbench</a><a href="${appHref('#review')}">Change review</a><a href="${appHref('#business')}">Pricing</a></nav>
  <a class="btn small back" href="${appHref()}">Open the app</a>
</header>

<main class="wl-main">
  <section class="wl-hero">
    <div class="wl-copy">
      <p class="eyebrow">Studio &amp; Assurance · early access</p>
      <h1>Rules change.<br/><em>Proof shouldn't.</em></h1>
      <p class="lede">The Workbench is free and live today. Studio and Assurance are for teams that change their rules every quarter and need to show, every time, exactly what changed and that the circuit on X Layer still does what they promised.</p>

      <ol class="wl-feats">
        <li>
          <span class="n">01</span>
          <div><h3>Version history &amp; change review <span class="live">Working preview</span></h3>
          <p>Every version of every rule is kept. Before you ship a new one, see exactly which situations it decides differently, then download the report.</p></div>
        </li>
        <li>
          <span class="n">02</span>
          <div><h3>Call alerts</h3>
          <p>Get told when a contract guarded by your circuit is called, and what the circuit decided.</p></div>
        </li>
        <li>
          <span class="n">03</span>
          <div><h3>Signed assurance reports</h3>
          <p>An equivalence proof of your live circuit against the approved rule, reviewed and signed, ready for auditors and regulators.</p></div>
        </li>
      </ol>

      <a class="proof-strip" href="https://www.oklink.com/xlayer/tx/0x6c3cc7ca8845453cc058d1c4efffff8bbf3c7332029740248e55912dae68c0ae" target="_blank" rel="noopener">
        <i></i><span><b>Already live on X Layer mainnet.</b> Our treasury guard is circuit #12 on TapeOut CPU 12, checked with eval() on 64/64 inputs.</span><span class="arr">→</span>
      </a>
    </div>

    <div class="wl-card" id="join">
      <div class="sheet-head"><span>EARLY ACCESS</span><span>FORM GW-01</span></div>
      <form id="wlform" novalidate>
        <label class="field">
          <span class="lab">Work email</span>
          <input id="email" name="email" type="email" inputmode="email" autocomplete="email" required placeholder="you@company.com" aria-describedby="email-err" />
          <span class="ferr" id="email-err" aria-live="polite"></span>
        </label>

        <fieldset class="field">
          <legend class="lab">Which plan interests you?</legend>
          <div class="seg wide" role="radiogroup">
            ${(['studio', 'assurance', 'either'] as Tier[]).map((t) => `<label><input type="radio" name="tier" value="${t}" ${t === initialTier ? 'checked' : ''}/><span>${t === 'studio' ? 'Studio · $29/mo' : t === 'assurance' ? 'Assurance · from $490' : 'Not sure yet'}</span></label>`).join('')}
          </div>
        </fieldset>

        <fieldset class="field">
          <legend class="lab">You are a…</legend>
          <div class="chips2">
            ${ROLES.map((r, i) => `<label><input type="radio" name="role" value="${r}" ${i === 0 ? 'checked' : ''}/><span>${ROLE_LABEL[r]}</span></label>`).join('')}
          </div>
        </fieldset>

        <label class="field">
          <span class="lab">Which rule would you put on-chain first? <small>Optional</small></span>
          <textarea name="rule" id="rule" rows="3" maxlength="600" placeholder="e.g. Refund instantly if delivered within 30 days, unless the order is above $500 or the customer had 3 refunds this quarter."></textarea>
          <span class="count" id="count">0 / 600</span>
        </label>

        <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off" /></label></div>

        <button class="btn primary wide" type="submit" id="submit">Request early access <span aria-hidden="true">→</span></button>
        <p class="formerr" id="formerr" role="alert"></p>
        <p class="fine">We use your email only to contact you about Gatewright early access. No tracking, no sharing, and removed whenever you ask.</p>
      </form>
      <div class="done" id="done" hidden tabindex="-1"></div>
    </div>
  </section>

  <section class="wl-faq" aria-labelledby="faq-h">
    <h2 id="faq-h">Questions</h2>
    <details><summary>What do I get by joining now?</summary><p>Early access to Studio before it opens publicly, founding pricing locked for the first year, and a direct line to tell us which rules you need first. The answer you give above shapes what we build.</p></details>
    <details><summary>Does the Workbench stay free?</summary><p>Yes. Compiling, verifying, rehearsing, taping out from your own wallet, proving any circuit and exporting code stay free. Paid plans are for history, monitoring and signed evidence.</p></details>
    <details><summary>Do you hold my keys or funds?</summary><p>Never. Every tape-out is signed by your own wallet. Gatewright reads X Layer through public endpoints and never touches a private key.</p></details>
    <details><summary>What happens to my email?</summary><p>It is stored only for the waitlist, is never shared or sold, and is deleted when you ask.</p></details>
  </section>
</main>

<footer class="foot">
  <div class="brand">${ICON}<span>Gatewright</span></div>
  <p>Compile business rules into TapeOut circuits on X Layer. Write the rule, ship it as silicon.</p>
</footer>
`

const form = $<HTMLFormElement>('#wlform')
const email = $<HTMLInputElement>('#email')
const rule = $<HTMLTextAreaElement>('#rule')
rule.addEventListener('input', () => { $('#count').textContent = `${rule.value.length} / 600` })
email.addEventListener('input', () => { $('#email-err').textContent = ''; email.removeAttribute('aria-invalid') })

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  const fd = new FormData(form)
  const value = String(fd.get('email') ?? '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    $('#email-err').textContent = 'Enter a valid email address.'
    email.setAttribute('aria-invalid', 'true')
    email.focus()
    return
  }
  const btn = $<HTMLButtonElement>('#submit')
  btn.disabled = true
  btn.innerHTML = '<i class="spin"></i>Saving your place…'
  $('#formerr').textContent = ''
  try {
    const res = await fetch('/api/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: value, tier: fd.get('tier'), role: fd.get('role'), rule: fd.get('rule'), website: fd.get('website') }),
    })
    const data = await res.json().catch(() => ({ ok: false, error: 'Unexpected response from the server.' }))
    if (!res.ok || !data.ok) throw new Error(data.error ?? `Request failed (${res.status})`)
    showDone(value, data.position, data.duplicate)
  } catch (err) {
    $('#formerr').textContent = (err as Error).message + ' Your details were not saved.'
    btn.disabled = false
    btn.innerHTML = 'Request early access <span aria-hidden="true">→</span>'
  }
})

function showDone(addr: string, position: number, duplicate: boolean) {
  form.hidden = true
  const done = $('#done')
  done.hidden = false
  done.innerHTML = `
    <svg class="tick" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg>
    <p class="mini">${duplicate ? 'Already on the list' : 'You are on the list'}</p>
    <p class="pos">You're <em>#${position}</em></p>
    <p>We'll write to <b>${esc(addr)}</b> when Studio opens${duplicate ? '. Your place is unchanged.' : '.'}</p>
    <div class="next">
      <a class="btn primary" href="${appHref('#review')}">Try change review now</a>
      <a class="btn" href="${appHref('#workbench')}">Open the workbench</a>
    </div>`
  done.focus()
}
