// Vercel serverless function: POST /api/waitlist
// Stores sign-ups in Upstash Redis via its REST API (connect "Upstash for Redis" from the Vercel Marketplace,
// which sets KV_REST_API_URL / KV_REST_API_TOKEN, or set UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).
// Emails are never returned by this endpoint. Without storage configured it answers 503 instead of pretending.
import { validateSignup } from '../src/core/waitlist.js'

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN

async function redis(commands: (string | number)[][]): Promise<{ result: unknown }[]> {
  const res = await fetch(`${URL_}/multi-exec`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  })
  if (!res.ok) throw new Error(`storage ${res.status}`)
  return res.json()
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

export async function POST(request: Request): Promise<Response> {
  if (!URL_ || !TOKEN) return json({ ok: false, error: 'The waitlist is not connected to storage yet. Please try again later.' }, 503)
  if (Number(request.headers.get('content-length') ?? 0) > 4096) return json({ ok: false, error: 'Too large.' }, 413)
  let body: unknown
  try { body = await request.json() } catch { return json({ ok: false, error: 'Send the form as JSON.' }, 400) }
  const s = validateSignup(body)
  if (typeof s === 'string') return json({ ok: false, error: s }, 400)

  // Simple per-IP rate limit: 5 sign-ups per 10 minutes.
  const ip = (request.headers.get('x-forwarded-for') ?? 'unknown').split(',')[0].trim()
  const [rate] = await redis([['INCR', `gw:rl:${ip}`], ['EXPIRE', `gw:rl:${ip}`, 600, 'NX']])
  if (Number(rate.result) > 5) return json({ ok: false, error: 'Too many attempts. Try again in a few minutes.' }, 429)

  const [added] = await redis([['SADD', 'gw:waitlist:emails', s.email]])
  if (Number(added.result) === 0) {
    const [pos] = await redis([['HGET', 'gw:waitlist:position', s.email]])
    return json({ ok: true, position: Number(pos.result) || 0, duplicate: true })
  }
  const [count] = await redis([['INCR', 'gw:waitlist:count']])
  const position = Number(count.result)
  await redis([
    ['HSET', 'gw:waitlist:position', s.email, position],
    ['RPUSH', 'gw:waitlist:entries', JSON.stringify({ ...s, position })],
  ])
  return json({ ok: true, position, duplicate: false })
}
