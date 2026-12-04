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

/** Each host has their own key, sent in the x-admin-key header:
 *    BIRTHDAY_ADMIN_KEY          the main host (named by BIRTHDAY_ADMIN_NAME, default "Roberto")
 *    BIRTHDAY_ADMIN_KEY_<NAME>   a co-host, e.g. BIRTHDAY_ADMIN_KEY_GLADYS signs in as "Gladys"
 *  Removing a variable (and redeploying) removes that person's access. */
function hosts(): { name: string; key: string }[] {
  const out: { name: string; key: string }[] = []
  for (const [k, v] of Object.entries(process.env)) {
    if (!v) continue
    if (k === "BIRTHDAY_ADMIN_KEY") {
      out.push({ name: process.env.BIRTHDAY_ADMIN_NAME || "Roberto", key: v })
    } else if (k.startsWith("BIRTHDAY_ADMIN_KEY_")) {
      const name = k
        .slice("BIRTHDAY_ADMIN_KEY_".length)
        .toLowerCase()
        .split("_")
        .filter(Boolean)
        .map((w) => w[0].toUpperCase() + w.slice(1))
        .join(" ")
      if (name) out.push({ name, key: v })
    }
  }
  return out
}

/** Returns the signed-in host's name, or the error response to send back. */
function signIn(req: Request): string | NextResponse {
  const all = hosts()
  if (!all.length) return json({ error: "Management is off: BIRTHDAY_ADMIN_KEY is not set" }, 503)
  const given = Buffer.from(req.headers.get("x-admin-key") ?? "")
  let found: string | null = null
  for (const h of all) {
    const want = Buffer.from(h.key)
    if (given.length === want.length && timingSafeEqual(given, want)) found ??= h.name
  }
  return found ?? json({ error: "Wrong key" }, 401)
}

async function state(you: string) {
  return { guests: await snapshot(), log: await getLog(), persistent, discord: discordConfigured, you }
}

export async function GET(req: Request) {
  const host = signIn(req)
  if (host instanceof NextResponse) return host
  try {
    return json(await state(host))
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
  const host = signIn(req)
  if (host instanceof NextResponse) return host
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
        await saveAnswer(guest, answer, "host", host)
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
    return json(await state(host))
  } catch (e) {
    console.error("[api/birthday/admin]", e)
    return json({ error: "Could not save" }, 503)
  }
}
