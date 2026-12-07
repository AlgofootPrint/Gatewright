// Shared by the waitlist page, the dev server middleware and the serverless function.
export const ROLES = ['dao', 'store', 'insurer', 'exchange', 'builder', 'other'] as const
export const TIERS = ['studio', 'assurance', 'either'] as const
export type Role = (typeof ROLES)[number]
export type Tier = (typeof TIERS)[number]

export interface Signup { email: string; role: Role; tier: Tier; rule: string; at: string }
export interface SignupResult { ok: true; position: number; duplicate: boolean }
export interface SignupError { ok: false; error: string }

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/

/** Validates untrusted input. Returns a clean Signup or an error message safe to show the user. */
export function validateSignup(raw: unknown): Signup | string {
  if (!raw || typeof raw !== 'object') return 'Send the form as JSON.'
  const r = raw as Record<string, unknown>
  if (typeof r.website === 'string' && r.website.trim()) return 'Rejected.' // honeypot: humans never see this field
  const email = typeof r.email === 'string' ? r.email.trim().toLowerCase() : ''
  if (email.length > 254 || !EMAIL.test(email)) return 'Enter a valid email address.'
  const role = (ROLES as readonly string[]).includes(r.role as string) ? (r.role as Role) : 'other'
  const tier = (TIERS as readonly string[]).includes(r.tier as string) ? (r.tier as Tier) : 'either'
  const rule = typeof r.rule === 'string' ? r.rule.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, 600) : ''
  return { email, role, tier, rule, at: new Date().toISOString() }
}
