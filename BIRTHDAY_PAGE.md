# Birthday page (`/birthday`)

A page for Breanna's birthday on Saturday, December 26, 2026. Guests open it to see the plan, tap their name on a shared guest list to say what they're in for, and see how to pay Roberto for their game room ticket.

Live URL once deployed: https://www.hernerdez.com/birthday

The guest list is the surprise: Breanna doesn't know who's coming, so don't send her the link.

## Files

| File | Purpose |
| --- | --- |
| `public/birthday.html` | The whole page: HTML, CSS and JS in one file. No build step, no imports from the rest of the site. |
| `public/birthday-admin.html` | The host's management page, served at `/birthday/admin`. |
| `app/api/birthday/route.ts` | What the guest page talks to: read the list, save an answer. |
| `app/api/birthday/admin/route.ts` | What the management page talks to. Needs the management key. |
| `lib/birthday.ts` | Storage (Redis), the starting guest list, the activity log and Discord messages. |
| `next.config.mjs` | The rewrites that map `/birthday` and `/birthday/admin` to the two files. |
| `BIRTHDAY_PAGE.md` | This document. |

## One-time setup: storage for the guest list

Answers are saved in an Upstash Redis store so everyone sees the same list.

1. Vercel dashboard → `roberto-portfolio` → Storage → Create → Upstash Redis (free plan).
2. Connect it to the project. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
3. Redeploy.

Until this is done the deployed list will not keep answers reliably. Locally, with those variables empty, answers are kept in memory until `npm run dev` restarts.

## One-time setup: management key and Discord

Add two environment variables in Vercel (Project → Settings → Environment Variables), then redeploy:

- `BIRTHDAY_ADMIN_KEY`: a long random string only you know, e.g. the output of `openssl rand -hex 24`. Without it the management page stays locked for everyone.
- `BIRTHDAY_ADMIN_KEY_GLADYS` (optional): a second key for a co-host. Any variable named `BIRTHDAY_ADMIN_KEY_<NAME>` signs that person in under that name; delete it and redeploy to remove their access. Their link is `https://www.hernerdez.com/birthday/admin#THEIR_KEY`.
- `DISCORD_WEBHOOK_URL`: in Discord, open the channel → Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL. Without it nothing is sent.

Open the management page once with the key after a `#`: `https://www.hernerdez.com/birthday/admin#YOUR_KEY`. The key is saved on that device and removed from the address bar, so afterwards `/birthday/admin` just opens. Anyone who has a key can edit everything, so each host keeps their own link to themselves. Use "Send a test message" at the bottom to check Discord.

## The management page (`/birthday/admin`)

- **Counts** of answers, game room, paid, each stop.
- **Lists to copy**: game room but not paid yet, paid, hasn't answered, and who is in for each stop, each with a Copy button for pasting into a text.
- **Guests**: one line per guest showing what they picked. Tap a name to set or clear any answer, rename or remove them (removing also deletes their answers); add guests at the bottom. Changes show on the guest page within 30 seconds.
- **Hosts**: each host has their own key, so the page shows "Signed in as ..." and the activity list says who made each change. "Copy my link" is for opening the page on another device of your own.
- **Activity**: the last 200 changes, newest first, marked with the host's name when a host made them. Several taps by one person within two minutes show as one line.
- **Discord**: you get one message when a guest finishes answering (8 seconds after their last tap, or when they leave the page), with their answer and the running totals. The same answer is never sent twice, and changes you make on the management page send nothing.

## What's on the page

- **Header**: name and date. The page is cream with pale green figures; a Dark mode button at the top right turns it black and makes the figures glow. The page itself does not mention the surprise, so say it in your text.
- **The plan**
  - 4:45 pm: meet at Bam Kazam, 8200 Washington Ave, Suite 100, Houston, TX 77007 (game room 5:00 to 7:00 pm, played in teams of 3 to 6; the note says some rooms have climbing and crawling)
  - about 10 min drive
  - 7:30 pm: dinner at Preslee's, 1430 W 19th St, Houston, TX 77008 (counter service)
  - about 20 min drive
  - After dinner: Grand Prize Bar, 1010 Banks St, Houston, TX 77006
  - Each stop has an "Open in Maps" link and a link to the venue.
- **Game room tickets**: Roberto books the 5:00 pm session for the whole group. Guests Zelle him $43.29 by Friday, December 18 and tick "I paid Roberto". His Zelle number is printed there with a copy button. Step 4 tells them to sign Bam Kazam's waiver; once the link is set, a "Sign the waiver" button appears here and under each guest's Game room tick.
- **Who's coming**: a card per stop (Game room, Preslee's, Grand Prize Bar) with the count and the names going, then Breanna at the top of the list with her mascot, and every guest. Tap a name to tick Game room, Preslee's, Grand Prize Bar or Can't make it. Ticking Game room opens "I paid Roberto" underneath it; until that is ticked, the amount and deadline sit right there. "Paid" is self-reported, so check it against Zelle and correct it on the management page. Each tap saves right away and shows up for everyone within 30 seconds.

## How the guest list works

- Answers are stored per guest in the Redis hash `bday:guests` (the edited guest list is in `bday:list`, the activity log in `bday:log`), shaped like `{ "game": true, "ticket": false, "dinner": true, "bar": false, "out": false }`.
- There is no login. Anyone with the link can change any name's answers. The page only accepts the names in the list and yes/no answers, so nobody can post text.
- The page remembers which name you tapped (`bday-me`) and the dark mode choice (`bday-lights`) in your own browser.
- If the list can't load, the plan still shows and guests are told to text Roberto.

## Editing

| To change | Where |
| --- | --- |
| Guest names | On the management page. (`DEFAULT_GUESTS` in `lib/birthday.ts` is only the starting list; once you add, rename or remove anyone there, the saved list is used.) |
| Her name, date | the `<h1>` and `.when` line in `public/birthday.html`, plus step 2 of the ticket guide |
| Times, venues, addresses, drive times | the `<ol class="plan">` block |
| Ticket amount, deadline, steps | the `<section class="ticket">` block, and `BOOK` in the script at the bottom (the copy shown under a guest's Game room tick) |
| Waiver link | `WAIVER` in the script at the bottom of `public/birthday.html`. Empty until Bam Kazam emails the link after booking. |
| Colors | the two `:root` blocks at the top of `<style>` (the first is the cream page, the second is dark mode) |
| Mascots | the `<symbol>` SVGs near the top of `<body>` |

## Notes

- The page has `<meta name="robots" content="noindex">` and is not linked from the site navigation. It is still public to anyone with the link, and it shows Roberto's Zelle phone number, so only send the link to guests.
- Fonts (Fredoka, Nunito) load from Google Fonts. Nothing else is external.
- $43.29 is Bam Kazam's listed Saturday price ($39.99) plus 8.25% sales tax. The page stays at that amount on purpose.
- Bam Kazam's reply (December 4): 5:00 pm on December 26 was available. 19 players cost $740.24, which is $38.96 each with the 10% discount for groups of 19 or more. They don't hold a session without full payment. Unused tickets are refunded before the date or on site, and tickets can be added if there is room.
- Every player signs a waiver. The link comes by email once the reservation is confirmed; put it in `WAIVER` and forward it to the group.
- Drive times are estimates for light traffic, written in by hand.

## After the party

Delete `public/birthday.html`, `public/birthday-admin.html`, `app/api/birthday/`, `lib/birthday.ts`, the rewrites in `next.config.mjs`, the birthday lines in `.env.example`, this file, the Redis store and the two environment variables in Vercel, and the Discord webhook.
