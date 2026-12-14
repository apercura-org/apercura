# ADR 0003: A public, read-only MCP server

- Status: accepted
- Date: 2026-12-14

## Context

People increasingly ask an AI assistant to find care: "a GP near me who speaks English", "which
pharmacy is open tonight in Nicosia", "when can I see this physiotherapist". The assistant then
reads whatever web page it finds, often a stale copy, without the source, the market's rules or
the warnings Apercura's pages carry. The [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) lets an assistant call a site's own tools instead, and read the same facts the site shows.

The directory's public pages are already public, cached and rate limited, and the read model
already decides what a page may show (objections, withheld pages, owner-hidden phones, noindex).
What an MCP server adds is a structured way to reach those same facts, so it must not widen what
is public, and it must not become a way around the booking flow's protections (ALTCHA
proof-of-work, email confirmation).

## Decision

### 1. One remote server, served by the web app at `/mcp`

`apps/web` serves the MCP endpoint at `https://apercura.org/mcp`
(`apps/web/src/app/mcp/route.ts`), outside the `[locale]` segment: the proxy does not localize
or redirect it, and the route answers in English with notices in the language asked for.

- **Transport**: Streamable HTTP, **stateless**. Every request builds a fresh server, answers in
  JSON and keeps nothing: no `Mcp-Session-Id`, no server-sent event stream (`GET` and `DELETE`
  answer 405). Clients that speak the 2025 protocol revisions are served statelessly too.
- **SDK**: the official TypeScript SDK, version 2 (`@modelcontextprotocol/server`, with
  `@modelcontextprotocol/client` for the tests). Version 2 is the maintained successor of
  `@modelcontextprotocol/sdk`: it is split into server and client packages, speaks standard
  `Request`/`Response` (`createMcpHandler(...).fetch`, which a Next.js route handler can return
  directly, with no Node.js `IncomingMessage` adapter), validates tool inputs with zod 4 (the
  version the app already uses) and serves the current protocol revision with the earlier ones
  in stateless mode.
- **Same code as the pages**: the tools call the server query functions the pages call
  (`getPractitionerPage`, `getEstablishment`, `searchOutcome`, `searchRedirect`, the duty
  queries, `bookingOptions` and `bookingSlots`). No SQL was added. Where a page computed a fact
  inline, the computation moved to a shared helper (`lib/practitioner-page-facts.ts`,
  `lib/establishment-page-facts.ts`, `server/search-outcome.ts`) used by both.

### 2. Four read-only tools

| Tool                     | What it returns                                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_care`            | What the search page shows for a kind of care or a name and a place: the listing it would open (with its count), matching practitioners and establishments |
| `get_page`               | The public facts of one practitioner's or establishment's page                                                                                             |
| `find_on_duty_pharmacy`  | The pharmacies on duty from the official rota where Apercura reads one; elsewhere the official services that say which pharmacy is on duty                 |
| `list_appointment_slots` | For a practitioner who takes online bookings: calendars, appointment types and free times, each with a link into the booking flow on apercura.org          |

Every tool is annotated `readOnlyHint: true`, `destructiveHint: false`. Every result carries the
canonical `https://apercura.org` URL of the page it comes from, the market, and the source
attribution the page shows (registry names, source dates, the data page). Every duty answer
carries the "call the pharmacy before you go" notice and the market's emergency numbers. The
server's `instructions` say what the directory is, which markets it covers, that it is not
medical advice, that an emergency means calling 112 (or the number given), and that a booking is
finished by the patient on apercura.org.

Notices come from the site's own message catalogs (next-intl), in the language the assistant
asks for (`language`, an ISO 639-1 code among the interface languages), English by default. The
facts of a page are those of its canonical, indexed version (France's pages in French, for
example).

### 3. Booking: list options and free times, link into the existing flow

Version 1 does not book. `list_appointment_slots` lists the open calendars, the active
appointment types (duration, new or existing patients, at the practice or a home visit) and up to
40 free times per type over at most 14 days, and gives each calendar, type and time a link:

```
https://apercura.org/fr/praticien/{slug}?rdv=1&agenda={calendar id}&motif={type id}&creneau={UTC instant}
```

Opening the link opens the booking panel on the page with that calendar, type and time chosen.
The preselection is a hint the page checks against the server, never a decision:

- the parameters are parsed strictly (`components/booking/preselection.ts`): UUIDs, a UTC ISO
  instant, at most a year ahead; anything else is ignored;
- the calendar and the type are chosen only if the server lists them open and active for that
  page; the time is chosen only if it is among the free times the server returns for that
  type; otherwise the panel opens at the step the patient would reach anyway;
- holding the time still needs the ALTCHA proof-of-work, the patient's details and the code sent
  by email. Nothing is held or written before the patient does that on the website.

Why not book through MCP now: a booking needs a patient's name, contact and sometimes a reason,
which is health data; taking it through an assistant means a third party (the assistant's
provider) carries it, the patient's identity cannot be verified by the server, and an
unauthenticated write endpoint would bypass the bot protections the website relies on. Linking
into the existing flow keeps all of that on apercura.org, where the patient sees the
practitioner's instructions and consents. A practitioner who does not take online bookings is
answered with "no online booking" and the page's public phone, if its owner shows it.

### 4. Public data only

A tool gives out only what the website itself serves **and indexes**:

- a page withheld while a removal request or an objection is checked, a suppressed page or an
  unknown one answers `NOT_FOUND`; a page the website serves with `noindex` (no public place of
  practice, for example) answers `NOT_AVAILABLE`, with nothing of its content;
- a merged page is followed once to its current page, as the website redirects;
- a phone its owner hid (`showPhone: false`) is never returned; owner fields the owner hid stay
  hidden, because the tools read the same payload as the page;
- search and listing results never carry phones (`get_page` gives them as the page shows them);
- an establishment's practitioners are its indexable ones only;
- `list_appointment_slots` checks that the page is readable and its booking open **before**
  reading any agenda, and returns free times only, never taken ones or anything about other
  patients.

### 5. Limits

- **Rate limit** per client, keyed on the keyed hash of its IP (IPv6 by /64) with the app's
  existing limiter (`consumeRateLimit`), in buckets of its own: 60 tool calls a minute
  (`mcp`) and 1,000 an hour (`mcp-hour`), across all tools. The booking reads also count
  against the booking services' own `booking-read` limit (120 a minute). Over a limit, the tool
  answers a `RATE_LIMITED` error result.
- **Sizes**: at most 20 search results, 10 pharmacies per duty day, 50 practitioners per
  establishment, 4 appointment types read per call and 40 free times per type, over 14 days at
  most.
- **Timeouts**: a tool call that takes more than 10 seconds answers `TIMEOUT`.
- **Request body**: 64 KiB at most (413 above).
- **Errors** are tool results with a stable code (`INVALID_INPUT`, `NOT_FOUND`,
  `NOT_AVAILABLE`, `RATE_LIMITED`, `TIMEOUT`, `INTERNAL_ERROR`) and a short message for the
  assistant. An unexpected error never passes its message on: the client reads
  `INTERNAL_ERROR`.

### 6. Security model

- **No identity, no cookies, no sessions.** The endpoint acts for no one: `Cookie` and
  `Authorization` headers are dropped before the server sees the request, and nothing is kept
  between requests.
- **Origin**: MCP's transport asks servers to validate `Origin` against DNS rebinding. The
  threat it addresses is a local server reachable from a web page; this server is public and
  holds nothing a web page could steal on someone's behalf. A request without `Origin` (a
  server-side client) is accepted; a request with one is accepted if it is a well-formed
  http(s) origin, and refused with 403 otherwise (`null`, for example).
- **CORS**: `Access-Control-Allow-Origin: *` without credentials, so browser-based MCP clients
  can call the server; preflights answer 204.
- **Headers**: `/mcp` answers with the API's strict content security policy,
  `Cross-Origin-Resource-Policy: cross-origin`, `X-Robots-Tag: noindex, nofollow` and
  `Cache-Control: no-store`.
- **Logs**: nothing beyond what the website logs. A failed tool logs its name and the error's
  kind and first frame, never the request body or a tool's arguments (which may hold what a
  user asked their assistant).

### 7. Privacy

The endpoint collects nothing new: no account, no cookie, no stored question. The only personal
data it processes is the caller's IP address, as a keyed hash in the rate-limit counters, which
the privacy notice already describes for the website ("keyed IP counters" against abuse). The
privacy notice is therefore not changed.

## Out of scope

- Booking, cancelling or holding an appointment, or any other write.
- Patients' names, contacts or health information, in any direction.
- Practitioner accounts, the owner space and the agenda.
- Registering the server in a public MCP registry (a founder decision, later).

## Later steps

- **Authenticated booking through MCP**, with OAuth 2.1 as the MCP authorization specification
  describes it: the patient signs in with apercura.org, consents to the assistant acting for
  them, and the server holds and confirms with the same checks as the website. It needs its own
  ADR and DPIA review first.
- Listing the server in public MCP registries once the endpoint has run in production.
- Resources or prompts (for example the markets and their coverage) if clients use them.
