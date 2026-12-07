import { describe as d, expect, it } from 'vitest'
import { parsePolicy } from '../src/core/policy'
import { diffPolicies, reportMarkdown } from '../src/core/diff'
import { TEMPLATES } from '../src/core/templates'

d('change review', () => {
  it('finds no change between a rule and a rewording of it', () => {
    const a = parsePolicy('input a\ninput b\noutput y = not (a and b)')
    const b = parsePolicy('input b\ninput a\noutput y = not a or not b')
    const r = diffPolicies(a, b)
    expect(r.changedCases).toBe(0)
    expect(r.outputs[0].status).toBe('same')
  })
  it('pinpoints exactly the situations a relaxed treasury rule newly approves', () => {
    const before = parsePolicy(TEMPLATES[0].text)
    const after = parsePolicy(TEMPLATES[0].text.replace('(cfo_signed and ceo_signed and cooldown_passed)', 'cfo_signed'))
    const r = diffPolicies(before, after)
    const approve = r.outputs.find((o) => o.name === 'approve')!
    expect(approve.newlyNo).toEqual([])
    // newly approved: budget, vendor, over limit, cfo signed, but not (ceo and cooldown) -> 3 of the 4 ceo/cooldown combos
    expect(approve.newlyYes.length).toBe(3)
    expect(approve.yesWhen!.every((w) => w.includes('within_budget') && w.includes('over_limit') && w.includes('cfo_signed'))).toBe(true)
  })
  it('matches facts by name and handles added facts and verdicts', () => {
    const a = parsePolicy('input a\noutput y = a')
    const b = parsePolicy('input a\ninput kyc\noutput y = a and kyc\noutput z = kyc')
    const r = diffPolicies(a, b)
    expect(r.facts).toEqual(['a', 'kyc'])
    expect(r.addedFacts).toEqual(['kyc'])
    expect(r.outputs.find((o) => o.name === 'z')!.status).toBe('added')
    expect(r.outputs.find((o) => o.name === 'y')!.newlyNo).toEqual([1]) // a=1, kyc=0
    expect(reportMarkdown(r, 'x', 'y')).toContain('## y: changed')
  })
})
