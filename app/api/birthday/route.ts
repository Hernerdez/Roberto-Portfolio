import { NextResponse } from "next/server"
import { notifyGuest, persistent, readAnswer, saveAnswer, snapshot } from "@/lib/birthday"

export const dynamic = "force-dynamic"

const NO_STORE = { "Cache-Control": "private, no-store" }
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE })

/** The guest list with everyone's answers, as shown on /birthday. */
export async function GET() {
  try {
    return json({ guests: await snapshot(), persistent })
  } catch (e) {
    console.error("[api/birthday]", e)
    return json({ error: "Guest list is unavailable" }, 503)
  }
}

/** Save: { id, game, ticket, dinner, bar, out } — id of a listed guest, the rest booleans.
 *  Done tapping: { id, notify: true } — sends the host one Discord message. */
export async function POST(req: Request) {
  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ error: "Body must be JSON" }, 400)
  }
  try {
    const guests = await snapshot()
    const guest = guests.find((p) => p.id === body?.id)
    if (!guest) return json({ error: "Unknown guest" }, 400)

    if (body.notify === true) {
      await notifyGuest(guest.id)
      return json({ ok: true })
    }

    const answer = readAnswer(body)
    if (!answer) return json({ error: "Each answer must be true or false" }, 400)
    await saveAnswer(guest, answer, "guest")
    return json({ guests: await snapshot(), persistent })
  } catch (e) {
    console.error("[api/birthday]", e)
    return json({ error: "Could not save" }, 503)
  }
}
