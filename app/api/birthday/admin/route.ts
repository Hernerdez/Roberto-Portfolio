import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import {
  cleanName,
  discord,
  discordConfigured,
  forgetGuest,
  getGuests,
  getLog,
  newId,
  persistent,
  readAnswer,
  saveAnswer,
  saveGuests,
  snapshot,
  totalsLine,
} from "@/lib/birthday"

export const dynamic = "force-dynamic"

const NO_STORE = { "Cache-Control": "private, no-store" }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE })

/** The host's key travels in the x-admin-key header and must match BIRTHDAY_ADMIN_KEY. */
function denied(req: Request): NextResponse | null {
  const expected = process.env.BIRTHDAY_ADMIN_KEY
  if (!expected) return json({ error: "Management is off: BIRTHDAY_ADMIN_KEY is not set" }, 503)
  const given = Buffer.from(req.headers.get("x-admin-key") ?? "")
  const want = Buffer.from(expected)
  if (given.length !== want.length || !timingSafeEqual(given, want)) return json({ error: "Wrong key" }, 401)
  return null
}

/** Optional name the host typed on the management page, for the activity log. */
function hostName(req: Request): string | undefined {
  try {
    return cleanName(decodeURIComponent(req.headers.get("x-admin-name") ?? "")) ?? undefined
  } catch {
    return undefined
  }
}

async function state() {
  return { guests: await snapshot(), log: await getLog(), persistent, discord: discordConfigured }
}

export async function GET(req: Request) {
  const no = denied(req)
  if (no) return no
  try {
    return json(await state())
  } catch (e) {
    console.error("[api/birthday/admin]", e)
    return json({ error: "Storage is unavailable" }, 503)
  }
}

/** Body: { action, ... }
 *  answer  { id, game, ticket, dinner, bar, out }   set a guest's answers
 *  add     { name }                                 add a guest
 *  rename  { id, name }
 *  remove  { id }                                   also deletes their answers
 *  test    {}                                       send a test Discord message */
export async function POST(req: Request) {
  const no = denied(req)
  if (no) return no
  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ error: "Body must be JSON" }, 400)
  }
  try {
    const guests = await getGuests()
    const guest = guests.find((p) => p.id === body?.id)
    switch (body?.action) {
      case "answer": {
        const answer = readAnswer(body)
        if (!guest) return json({ error: "Unknown guest" }, 400)
        if (!answer) return json({ error: "Each answer must be true or false" }, 400)
        await saveAnswer(guest, answer, "host", hostName(req))
        break
      }
      case "add": {
        const name = cleanName(body.name)
        if (!name) return json({ error: "Name must be 1 to 40 characters" }, 400)
        if (guests.length >= 100) return json({ error: "Guest list is full" }, 400)
        await saveGuests([...guests, { id: newId(name, guests), name }])
        break
      }
      case "rename": {
        const name = cleanName(body.name)
        if (!guest) return json({ error: "Unknown guest" }, 400)
        if (!name) return json({ error: "Name must be 1 to 40 characters" }, 400)
        await saveGuests(guests.map((p) => (p.id === guest.id ? { ...p, name } : p)))
        break
      }
      case "remove": {
        if (!guest) return json({ error: "Unknown guest" }, 400)
        await saveGuests(guests.filter((p) => p.id !== guest.id))
        await forgetGuest(guest.id)
        break
      }
      case "test": {
        if (!discordConfigured) return json({ error: "DISCORD_WEBHOOK_URL is not set" }, 400)
        const sent = await discord(`Test from the birthday page.\n${totalsLine(await snapshot())}`)
        if (!sent) return json({ error: "Discord did not accept the message. Check the webhook link." }, 502)
        break
      }
      default:
        return json({ error: "Unknown action" }, 400)
    }
    return json(await state())
  } catch (e) {
    console.error("[api/birthday/admin]", e)
    return json({ error: "Could not save" }, 503)
  }
}
