export interface Template { id: string; title: string; who: string; text: string }

export const TEMPLATES: Template[] = [
  {
    id: 'treasury',
    title: 'Treasury spend guard',
    who: 'DAOs & on-chain teams',
    text: `# Treasury spend guard: who may move funds, and when a human must look.
input  within_budget     "Spend fits this month's budget line"
input  over_limit        "Amount is above the single-payment limit"
input  cfo_signed        "CFO co-signed"
input  ceo_signed        "CEO co-signed"
input  vendor_listed     "Recipient is on the vendor allowlist"
input  cooldown_passed   "24h since the last large payment"

output approve  = within_budget and vendor_listed and (not over_limit or (cfo_signed and ceo_signed and cooldown_passed))
output escalate = over_limit and not (cfo_signed and ceo_signed) or not vendor_listed
`,
  },
  {
    id: 'refund',
    title: 'Refund auto-approval',
    who: 'Online stores & marketplaces',
    text: `# Refund desk: approve the easy cases instantly, route the rest.
input  delivered        "Carrier confirmed delivery"
input  within_window    "Request is within 30 days"
input  item_returned    "Return scan received"
input  high_value       "Order above the review threshold"
input  repeat_refunder  "3+ refunds in 90 days"

output auto_refund   = within_window and (not delivered or item_returned) and not high_value and not repeat_refunder
output manual_review = within_window and (high_value or repeat_refunder)
`,
  },
  {
    id: 'parametric',
    title: 'Parametric crop cover',
    who: 'Insurers & co-ops',
    text: `# Pays out when 2 of 3 weather feeds agree the season failed.
input  policy_active    "Premium paid, inside cover period"
input  feed_a_drought   "Feed A: rainfall below trigger"
input  feed_b_drought   "Feed B: rainfall below trigger"
input  feed_c_drought   "Feed C: rainfall below trigger"
input  already_paid     "Payout already made this season"

output payout   = policy_active and not already_paid and (feed_a_drought and feed_b_drought or feed_a_drought and feed_c_drought or feed_b_drought and feed_c_drought)
output disputed = policy_active and (feed_a_drought xor feed_b_drought xor feed_c_drought) and not (feed_a_drought and feed_b_drought and feed_c_drought)
`,
  },
  {
    id: 'access',
    title: 'Trading access tiers',
    who: 'Exchanges & token issuers',
    text: `# Who may trade what. Sanctions always win.
input  kyc_passed     "Identity verified"
input  sanctioned     "Address on a sanctions list"
input  region_ok      "Jurisdiction is served"
input  accredited     "Accredited investor"
input  quiz_passed    "Passed the risk quiz"

output spot        = kyc_passed and region_ok and not sanctioned
output derivatives = kyc_passed and region_ok and not sanctioned and (accredited or quiz_passed)
output freeze      = sanctioned
`,
  },
]
