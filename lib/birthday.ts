/** Storage and notifications for the /birthday page. See BIRTHDAY_PAGE.md.
 *  Data lives in Upstash Redis; without credentials (local dev) it lives in memory. */

export interface Guest {
  id: string
  name: string
}

/** "ticket" means the guest says they paid the host for their game room ticket. */
export const FIELDS = ["game", "ticket", "dinner", "bar", "out"] as const
export type Field = (typeof FIELDS)[number]
export type Answer = Record<Field, boolean>

export interface LogEntry {
  /** ms since epoch */
  t: number
  id: string
  name: string
  by: "guest" | "host"
  /** Host's name, when they gave one on the management page. */
  who?: string
  text: string
}

/** Starting guest list. Once the host edits the list on the management page,
 *  the edited list (stored in Redis) is used instead of this one. */
const DEFAULT_GUESTS: Guest[] = [
  { id: "roberto", name: "Roberto" },
  { id: "gladys", name: "Gladys" },
  { id: "josh", name: "Josh" },
  { id: "vanessa", name: "Vanessa" },
  { id: "mermaid", name: "Mermaid" },
  { id: "kayla", name: "Kayla" },
  { id: "chris", name: "Chris" },
  { id: "peter", name: "Peter" },
  { id: "hanna", name: "Hannah" },
  { id: "abraham", name: "Abraham" },
  { id: "daniel", name: "Daniel" },
  { id: "erik", name: "Erik" },
  { id: "erik-gf", name: "Mariana" },
  { id: "medina", name: "Medina" },
  { id: "medina-gf", name: "Italia" },
  { id: "sol", name: "Sol" },
  { id: "hector", name: "Héctor" },
  { id: "hector-bff", name: "Héctor's bff" },
]

const K = { answers: "bday:guests", list: "bday:list", log: "bday:log", notified: "bday:notified" }
const LOG_MAX = 200
/** Taps by the same person within this window collapse into one log line. */
const LOG_MERGE_MS = 2 * 60_000

const redisUrl = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
const redisToken = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
export const persistent = Boolean(redisUrl && redisToken)

interface Memory {
  answers: Map<string, string>
  notified: Map<string, string>
  list: string | null
  log: string[]
}
const g = globalThis as unknown as { __bday?: Memory }
const fresh: Memory = { answers: new Map(), notified: new Map(), list: null, log: [] }
const mem: Memory = (g.__bday ??= fresh)

async function redis<T = unknown>(command: (string | number)[]): Promise<T> {
  const res = await fetch(redisUrl!, {
    method: "POST",
    headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  })
  if (!res.ok) throw new Error(`${res.status} from Redis`)
  return ((await res.json()) as { result: T }).result
}

// ── guest list ──────────────────────────────────────────────────────────────

export async function getGuests(): Promise<Guest[]> {
  const raw = persistent ? await redis<string | null>(["GET", K.list]) : mem.list
  if (!raw) return DEFAULT_GUESTS
  try {
    const list = JSON.parse(raw) as Guest[]
    return Array.isArray(list) ? list : DEFAULT_GUESTS
  } catch {
    return DEFAULT_GUESTS
  }
}

export async function saveGuests(list: Guest[]): Promise<void> {
  const raw = JSON.stringify(list)
  if (persistent) await redis(["SET", K.list, raw])
  else mem.list = raw
}

export function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null
  const name = v.replace(/\s+/g, " ").trim()
  return name.length >= 1 && name.length <= 40 ? name : null
}

export function newId(name: string, taken: Guest[]): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "guest"
  let id = base
  for (let n = 2; taken.some((p) => p.id === id); n++) id = `${base}-${n}`
  return id
}

// ── answers ─────────────────────────────────────────────────────────────────

/** Booleans only; "can't make it" clears the rest; a ticket needs the game room. */
export function readAnswer(body: Record<string, unknown>): Answer | null {
  if (FIELDS.some((f) => typeof body[f] !== "boolean")) return null
  const a = Object.fromEntries(FIELDS.map((f) => [f, body[f]])) as Answer
  if (a.out) a.game = a.ticket = a.dinner = a.bar = false
  if (!a.game) a.ticket = false
  return a
}

const isEmpty = (a: Answer) => FIELDS.every((f) => !a[f])

function parseAnswer(raw: string | undefined): Answer | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<Answer>
    return { game: !!v.game, ticket: !!v.ticket, dinner: !!v.dinner, bar: !!v.bar, out: !!v.out }
  } catch {
    return null
  }
}

async function readHash(key: string, local: Map<string, string>): Promise<Map<string, string>> {
  if (!persistent) return local
  const flat = (await redis<string[] | null>(["HGETALL", key])) ?? []
  const out = new Map<string, string>()
  for (let i = 0; i + 1 < flat.length; i += 2) out.set(flat[i], flat[i + 1])
  return out
}

export async function snapshot(): Promise<(Guest & { answer: Answer | null })[]> {
  const [guests, stored] = await Promise.all([getGuests(), readHash(K.answers, mem.answers)])
  return guests.map((p) => ({ ...p, answer: parseAnswer(stored.get(p.id)) }))
}

export async function saveAnswer(guest: Guest, a: Answer, by: LogEntry["by"], who?: string): Promise<void> {
  const empty = isEmpty(a)
  if (!persistent) {
    if (empty) mem.answers.delete(guest.id)
    else mem.answers.set(guest.id, JSON.stringify(a))
  } else if (empty) {
    await redis(["HDEL", K.answers, guest.id])
  } else {
    await redis(["HSET", K.answers, guest.id, JSON.stringify(a)])
  }
  await addLog({ t: Date.now(), id: guest.id, name: guest.name, by, ...(who ? { who } : {}), text: describe(empty ? null : a) })
}

export async function forgetGuest(id: string): Promise<void> {
  if (!persistent) {
    mem.answers.delete(id)
    mem.notified.delete(id)
  } else {
    await redis(["HDEL", K.answers, id])
    await redis(["HDEL", K.notified, id])
  }
}

export function describe(a: Answer | null): string {
  if (!a || isEmpty(a)) return "cleared their answers"
  if (a.out) return "can't make it"
  const parts: string[] = []
  if (a.game) parts.push(a.ticket ? "game room (paid)" : "game room (not paid yet)")
  if (a.dinner) parts.push("Preslee's")
  if (a.bar) parts.push("Grand Prize Bar")
  return parts.join(", ")
}

// ── activity log ────────────────────────────────────────────────────────────

export async function addLog(entry: LogEntry): Promise<void> {
  const raw = JSON.stringify(entry)
  try {
    const latestRaw = persistent ? await redis<string | null>(["LINDEX", K.log, 0]) : mem.log[0]
    const latest = latestRaw ? (JSON.parse(latestRaw) as LogEntry) : null
    const merge = latest && latest.id === entry.id && latest.by === entry.by && latest.who === entry.who && entry.t - latest.t < LOG_MERGE_MS
    if (!persistent) {
      if (merge) mem.log[0] = raw
      else mem.log.unshift(raw)
      mem.log.length = Math.min(mem.log.length, LOG_MAX)
    } else if (merge) {
      await redis(["LSET", K.log, 0, raw])
    } else {
      await redis(["LPUSH", K.log, raw])
      await redis(["LTRIM", K.log, 0, LOG_MAX - 1])
    }
  } catch (e) {
    // The log is a convenience; never fail a guest's save because of it.
    console.error("[birthday] log", e)
  }
}

export async function getLog(): Promise<LogEntry[]> {
  const raw = persistent ? await redis<string[]>(["LRANGE", K.log, 0, LOG_MAX - 1]) : mem.log
  return raw.flatMap((r) => {
    try {
      return [JSON.parse(r) as LogEntry]
    } catch {
      return []
    }
  })
}

// ── Discord ─────────────────────────────────────────────────────────────────

export const discordConfigured = Boolean(process.env.DISCORD_WEBHOOK_URL)

const ADMIN_URL = "https://www.hernerdez.com/birthday/admin"
const GREEN = 0x74ff86
const RED = 0xef4444
const GREY = 0x8a8f8a

interface Embed {
  title: string
  url?: string
  color: number
  description?: string
  fields?: { name: string; value: string; inline?: boolean }[]
  footer?: { text: string }
  timestamp?: string
}

/** `content` is the plain line phones show in the push notification; the embed is the card. */
export async function discord(content: string, embed?: Embed): Promise<boolean> {
  const url = process.env.DISCORD_WEBHOOK_URL
  if (!url) return false
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, embeds: embed ? [embed] : [], allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(4000),
    })
    return res.ok
  } catch (e) {
    console.error("[birthday] discord", e)
    return false
  }
}

type Row = Guest & { answer: Answer | null }

/** The "where things stand" fields shared by every card. */
function standing(all: Row[]): NonNullable<Embed["fields"]> {
  const n = (f: Field) => all.filter((p) => p.answer?.[f]).length
  const owing = all.filter((p) => p.answer?.game && !p.answer.ticket).map((p) => p.name)
  const fields = [
    {
      name: "So far",
      value: [
        `🎮 Game room: **${n("game")}** (${n("ticket")} paid)`,
        `🍔 Preslee's: **${n("dinner")}**`,
        `🍸 Grand Prize Bar: **${n("bar")}**`,
        `🚫 Can't make it: **${n("out")}**`,
        `⏳ Not answered: **${all.filter((p) => !p.answer).length}** of ${all.length}`,
      ].join("\n"),
    },
  ]
  if (owing.length) fields.push({ name: `Game room, not paid yet (${owing.length})`, value: owing.join(", ").slice(0, 1000) })
  return fields
}

const FOOTER = { text: "Breanna's birthday, Sat Dec 26" }

function guestCard(guest: Row, all: Row[], changed: boolean): Embed {
  const a = guest.answer
  const yes = "✅ Going"
  const no = "➖ Not going"
  let title = changed ? `${guest.name} changed their answer` : `${guest.name} answered`
  let color = GREEN
  if (!a) {
    title = `${guest.name} cleared their answers`
    color = GREY
  } else if (a.out) {
    title = `${guest.name} can't make it`
    color = RED
  }
  const picks: NonNullable<Embed["fields"]> =
    a && !a.out
      ? [
          { name: "🎮 Game room", value: a.game ? `${yes}\n${a.ticket ? "💸 Paid" : "⏳ Not paid yet"}` : no, inline: true },
          { name: "🍔 Preslee's", value: a.dinner ? yes : no, inline: true },
          { name: "🍸 Grand Prize Bar", value: a.bar ? yes : no, inline: true },
        ]
      : []
  return { title, url: ADMIN_URL, color, fields: [...picks, ...standing(all)], footer: FOOTER, timestamp: new Date().toISOString() }
}

export async function discordTest(): Promise<boolean> {
  const all = await snapshot()
  return discord("Test from the birthday page", {
    title: "Notifications are working",
    url: ADMIN_URL,
    color: GREEN,
    description: "You'll get a card like this each time a guest answers or changes their answer.",
    fields: standing(all),
    footer: FOOTER,
    timestamp: new Date().toISOString(),
  })
}

/** Sends one Discord card with the guest's current answer, unless that exact
 *  answer was already sent. The page calls this once a guest stops tapping. */
export async function notifyGuest(id: string): Promise<void> {
  if (!discordConfigured) return
  const all = await snapshot()
  const guest = all.find((p) => p.id === id)
  if (!guest) return
  const now = JSON.stringify(guest.answer)
  const before = persistent ? await redis<string | null>(["HGET", K.notified, id]) : mem.notified.get(id)
  if ((before ?? "null") === now) return
  const sent = await discord(`${guest.name}: ${describe(guest.answer)}`, guestCard(guest, all, before != null))
  if (!sent) return
  if (persistent) await redis(["HSET", K.notified, id, now])
  else mem.notified.set(id, now)
}
