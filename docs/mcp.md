# Apercura for AI assistants (MCP)

Apercura runs a public, read-only [Model Context Protocol](https://modelcontextprotocol.io)
server. An AI assistant connected to it can search the directory, read a practitioner's or
establishment's page, find an on-duty pharmacy and list the free appointment times of a
practitioner who takes online bookings, then send the user to apercura.org to book.

- **Endpoint**: `https://apercura.org/mcp`
- **Transport**: Streamable HTTP, stateless, JSON answers
- **Authentication**: none. The server reads public pages only and acts for no one.

Design decisions, the security model and what comes later are in
[ADR 0003](./adr/0003-mcp-server.md).

## Connect a client

### Claude (web and desktop apps)

Settings, Connectors, **Add custom connector**: name it `Apercura` and enter
`https://apercura.org/mcp`. No OAuth client ID or secret is needed.

### Claude Code

```sh
claude mcp add --transport http apercura https://apercura.org/mcp
```

### Other clients

Any client that speaks MCP over Streamable HTTP can use the URL as is. For a client that only
launches local (stdio) servers, the [`mcp-remote`](https://www.npmjs.com/package/mcp-remote)
bridge works:

```json
{
	"mcpServers": {
		"apercura": { "command": "npx", "args": ["-y", "mcp-remote", "https://apercura.org/mcp"] }
	}
}
```

To try the tools by hand, the MCP Inspector:

```sh
npx @modelcontextprotocol/inspector --cli https://apercura.org/mcp --transport http --method tools/list
```

## Tools

Every result carries the canonical `https://apercura.org` URL of the page it comes from, the
market (ISO 3166 code, `FR`, `CY`…), and the sources the page cites. Every tool takes an optional
`language` (ISO 639-1, one of the site's interface languages) for its notices; English by
default.

### `search_care`

Searches as the site's search page does.

| Input          | Type    | Notes                                                                        |
| -------------- | ------- | ---------------------------------------------------------------------------- |
| `query`        | string  | A kind of care, a specialty or a name (`"general practitioner"`, `"Martin"`) |
| `place`        | string  | Optional: a town, district or postcode                                       |
| `place_id`     | string  | Optional: a candidate's id from an earlier ambiguous answer                  |
| `market`       | string  | Optional market; inferred from the place, else France                        |
| `new_patients` | boolean | Optional: only those who state that they take new patients                   |
| `limit`        | 1 to 20 | Default 10                                                                   |

Returns the listing page the site would open (with its practitioner count), the matching
practitioners (name, profession, town, address, page URL, whether they take new patients with the
day it was stated, online booking, next free time) and establishments, how many practitioners of
the search have stated whether they take new patients (`newPatientsStated`), and the URL of the
search page itself. Phones are not part of search results: `get_page` gives them as the page shows
them.

Example: `{"query": "dentist", "place": "Lyon"}`.

### `get_page`

The public facts of one page: practitioner, facility or establishment.

| Input               | Type   | Notes                                                                   |
| ------------------- | ------ | ----------------------------------------------------------------------- |
| `url`               | string | A page URL on apercura.org, any interface language                      |
| `market` and `slug` | string | Instead of `url`: the market and the page's slug (as in search results) |

Returns the name, profession and specialty, places of practice with addresses and public phones,
the opening hours and absences an owner states (the usual week, each range with its kind, then the
next 14 days by date, `nextDays`: each day's status `open`, `closed`, `absent`, `holiday` or
`exception`, its ranges, the public holiday, the note of special hours and the locum named on the
page), whether each place takes new patients (with the day it was stated), languages, website, accessibility, fees where the market shows them, whether the
practitioner takes online bookings (with the next free time and the page's booking link), the
sources and their dates, and when the page was last updated. For an establishment, its kind,
address, phone and the practitioners listed on its page.

Example: `{"url": "https://apercura.org/fr/praticien/anne-martin-10001234567"}`.

### `find_on_duty_pharmacy`

| Input      | Type   | Notes                                                               |
| ---------- | ------ | ------------------------------------------------------------------- |
| `market`   | string | Required (`CY`, `ES`, `FR`…)                                        |
| `place`    | string | Optional: a town or district                                        |
| `place_id` | string | Optional: a candidate's id from an earlier ambiguous answer         |
| `at`       | string | Optional: an ISO 8601 date-time with offset, within the next 7 days |

Where Apercura reads the official rota (Cyprus; Madrid, Navarra, Castellón and Zaragoza in Spain;
Friuli Venezia Giulia and Florence in Italy), returns the pharmacies on duty at that time and
next, with address, phone and hours, and when the rota was fetched. Elsewhere, it returns the
official services that say which pharmacy is on duty (with their price when stated), the market's
rules and the place's pharmacies in the directory. Every answer includes the advice to call the
pharmacy before going and the emergency numbers.

Example: `{"market": "CY", "place": "Lefkosia"}`.

### `list_appointment_slots`

For a practitioner who takes online bookings on Apercura.

| Input                         | Type              | Notes                                                            |
| ----------------------------- | ----------------- | ---------------------------------------------------------------- |
| `url`, or `market` and `slug` | string            | The practitioner's page                                          |
| `appointment_type_id`         | UUID              | Optional: one appointment type only                              |
| `from`                        | `YYYY-MM-DD`      | Optional: first day, in the practice's time zone (default today) |
| `days`                        | 1 to 14           | Default 7                                                        |
| `patient`                     | `new`, `existing` | Optional: types open to that kind of patient                     |

Returns each open calendar (place, time zone, whether it accepts new patients, the practice's
instructions) and its appointment types (name, duration, at the practice, by video or home visit), each
with up to 40 free times. Every calendar, type and time has a `bookingUrl`. A practitioner
without online booking is answered with `online: false` and the page's public phone.

Example: `{"url": "https://apercura.org/fr/praticien/anne-martin-10001234567", "days": 3}`.

## Booking

The server cannot book, hold or cancel a time, and never takes a patient's name, contact or
health information. A `bookingUrl` opens the practitioner's page on apercura.org with the booking
panel on the chosen calendar, appointment type and time:

```
https://apercura.org/fr/praticien/{slug}?rdv=1&agenda={calendar id}&motif={type id}&creneau={UTC instant}
```

The page checks each value against what the server lists, so a stale or edited link only opens
the panel at an earlier step. The patient then enters their details and confirms with the code
sent by email, as for any booking on the site.

## Limits and errors

- 60 tool calls a minute and 1,000 an hour per client IP; free-time reads also count toward the
  booking limit of the site.
- At most 20 search results, 10 pharmacies per duty day, 50 practitioners per establishment, 4
  appointment types and 40 free times per type per call, 14 days at most.
- A call that takes more than 10 seconds answers `TIMEOUT`; request bodies are capped at 64 KiB.

Errors are tool results (`isError: true`) whose JSON holds `error.code` and `error.message`:

| Code             | Meaning                                                                             |
| ---------------- | ----------------------------------------------------------------------------------- |
| `INVALID_INPUT`  | An argument the server cannot use (a URL outside apercura.org, a date out of range) |
| `NOT_FOUND`      | No such page or place (ambiguous places come with `candidates`)                     |
| `NOT_AVAILABLE`  | The page exists but is not indexed, so the server does not give it out              |
| `RATE_LIMITED`   | Too many calls; try again later                                                     |
| `TIMEOUT`        | The directory took too long                                                         |
| `INTERNAL_ERROR` | Something failed on the server                                                      |

## What the server gives out

Exactly what the public, indexed pages show, and nothing else: pages withheld during a removal
request or objection, suppressed pages and pages without public activity are not returned;
phones their owners hid are left out; free times only, never anything about other patients.

## Terms and privacy

Use of the server falls under the site's [terms](https://apercura.org/fr/conditions) and
[privacy notice](https://apercura.org/fr/confidentialite). The server keeps nothing of a
request: no account, cookie or session, and no logging of tool arguments. Rate limiting counts a
keyed hash of the caller's IP address, as for the website, deleted when its window ends. The data
comes from official registries under their licences; quote the sources each answer gives. This
is a directory, not medical advice: in an emergency, call 112 or the local emergency number.
