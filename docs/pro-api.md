# The API for professionals' software

A read-only API over the directory, for software that needs to find a practitioner, an establishment or
a pharmacy on duty; a page that says what it is and takes requests for it; and the list of the people who
do not want to be approached by a sales person. There is no price and no self-service: an administrator
reads a request, writes back, and creates a key.

- **Two switches, both off by default** ([configuration](./configuration.md)). `FEATURE_PRO_API=true`
  opens `/api/v1` to the keys. `FEATURE_PRO_API_PAGE=true` opens France's page `/fr/api` and the form
  `/fr/opposition-demarchage`. Either one opens the administrators' screens. Off, the API answers 404,
  the pages are pages that do not exist, and the procedures answer `NOT_FOUND`.
- **Registers only.** What a practitioner wrote on their own page (text, photo, fees, languages, places
  they added) is theirs and is never in an answer.
- **Never a patient, an appointment or an account.** The API reads the schema `directory` alone.

## Licences

`packages/core/src/api/sources.ts` lists, by country, the sources whose licence allows reuse by a paid
service, each with the document of this repository the decision was read in. The list is **closed by
default**: a source, a register or a country it does not name is never served, whatever the website
shows. A register is served only when every source its pages are built from is allowed.

| Country        | Practitioners | Establishments | On duty | Places |
| -------------- | ------------- | -------------- | ------- | ------ |
| France         | yes           | yes            | –       | yes    |
| Austria        | yes           | –              | –       | yes    |
| Latvia         | yes           | yes            | –       | yes    |
| United Kingdom | –             | yes            | –       | yes    |
| Czechia        | –             | yes            | –       | yes    |
| Italy          | –             | yes            | yes     | yes    |
| Finland        | –             | yes            | –       | yes    |
| Lithuania      | –             | yes            | –       | yes    |
| Cyprus         | –             | yes            | yes     | yes    |
| Sweden         | –             | yes            | –       | yes    |
| Spain          | –             | –              | yes     | –      |

Left out on purpose:

- **Estonia**: the register is under CC BY-NC-SA 3.0, non commercial;
- **Ireland**: the re-use conditions of its registers restrict what a product may be used for;
- **Spain's directory**: Catalonia's lists state no licence and complete the Ministry's centres. Its rotas
  have their own licences;
- **Slovenia**: part of its data comes from a list without a stated licence;
- **Germany, Malta, Iceland**: pages built from OpenStreetMap, whose licence (ODbL) has its own share-alike
  conditions;
- **Poland**: its register asks for a credit with two dates in its own words;
- **every other country**: our documents do not settle paid reuse for each source of a page.

France publishes no rota we import, so no pharmacy on duty is served there.

To open a source: read its licence, record it in [data-import.md](./data-import.md), add it to the
country's `sources` with that reference, then to its register. `sources.test.ts` refuses a source without a
credit or without a reference.

Every answer carries `sources`: name, publisher, licence, the credit to print and the date of the data when
its publisher gives one; and `checked_on`, the day the country's sources were last checked. The customer
prints the credits where the data is shown.

## Using it

```
GET https://apercura.org/api/v1/practitioners?profession=medecin-generaliste&place=1234
Authorization: Bearer apk_…
```

| Address                       | Scope            | Parameters                                                                         |
| ----------------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| `/api/v1/practitioners`       | `practitioners`  | `country`, `profession`, `place`, `lat` + `lon` + `radius_km`, `limit`, `cursor`   |
| `/api/v1/practitioners/{id}`  | `practitioners`  | `country`. The id is the register's number (an RPPS in France) or the page's slug  |
| `/api/v1/establishments`      | `establishments` | as practitioners                                                                   |
| `/api/v1/establishments/{id}` | `establishments` | `country`. The id is the register's number (a FINESS number in France) or the slug |
| `/api/v1/pharmacies-on-duty`  | `duty`           | `country` (required), `place`                                                      |
| `/api/v1/places`              | `places`         | `country`, `q` (a name or a postcode), `limit`, `cursor`                           |
| `/api/v1/openapi.json`        | none, no key     | the OpenAPI 3.1 description                                                        |

- `country` is `FR` unless said otherwise. An unknown, repeated or malformed parameter is a 400, never
  ignored.
- `profession` takes the value a page's `listing` field gives. `place` takes an id of `/api/v1/places`, for
  a commune, an arrondissement, a department or a region.
- Around a point, the radius is 50 km at most and the nearest come first, with `distance_m`.
- A field without a value is `null`, never left out.

**Pages.** A list holds 50 rows, 200 at most (`limit`), and `next_cursor`, to send back as `cursor` with the
same filters; `null` on the last page. Lists are read by key and not by offset: a page far in costs what the
first one does, and nothing is read twice when the register changes meanwhile. A search of places by name
has one page of 20.

**Who is never in an answer.** The same people as on the website: a page withheld while a removal request is
checked, a suppressed one, one that left its register, one the website does not index. Directory answers
are read from the database each time, so a page removed is gone from the next one. Rotas are those of the
website's pages, five minutes old at most. A phone its owner hid is
`null`.

**Unchanged answers.** Each answer has an `ETag`. Sent back in `If-None-Match`, it gives a 304 without a
body. That still counts as a request.

**Errors** are `application/problem+json` (RFC 9457), with a stable `code`:

| Status | `code`                                                                                   |
| ------ | ---------------------------------------------------------------------------------------- |
| 400    | `INVALID_PARAMETER`, `INVALID_CURSOR`                                                    |
| 401    | `INVALID_KEY`                                                                            |
| 403    | `SCOPE_NOT_GRANTED`                                                                      |
| 404    | `NOT_FOUND`, `PLACE_NOT_FOUND`                                                           |
| 429    | `MINUTE_QUOTA_EXCEEDED`, `DAILY_QUOTA_EXCEEDED`, `TOO_MANY_REQUESTS`, with `Retry-After` |
| 500    | `INTERNAL_ERROR`                                                                         |

**Versions.** Within `v1`, fields are only ever added. Renaming or removing one takes a `v2` next to it.
`openapi.json` is written by hand (`server/pro-api/openapi.ts`); `openapi.test.ts` compares it with the zod
schemas of `server/pro-api/schemas.ts`, fields and parameters alike.

## Keys

An administrator creates a key at `/pro/admin/demandes-api` for a named organisation, with the parts it
opens, its requests per minute and per day, and its duration (two years at most).

- The key is shown **once**. The database keeps its SHA-256 and its first 12 characters, to tell two keys
  apart. A lost key is revoked and replaced.
- A revoked or expired key answers 401 at once.
- Both quotas are counted by one atomic statement each, so requests sent together do not pass them. Days are
  counted in UTC. `X-Quota-Limit` and `X-Quota-Remaining` give the day's. A request refused for its scope
  costs nothing; one with a wrong parameter does.
- The only trace of use is a number of requests per key and day. What was asked is not recorded.
- Without a valid key, a client has 60 attempts a minute.
- Creating and revoking a key are in the platform's audit log.

## Requests for access

`/fr/api` is in every language of France's site. Its form asks for the organisation, the person's role, the
need, the volume expected and a work e-mail address. It carries an ALTCHA proof of work, a honeypot, and
the same limit per client as the other public forms. The request is encrypted with the platform key and
read at `/pro/admin/demandes-api`, where opening one is audited. It sends no e-mail, to anyone.

Requests are deleted 12 months after they were sent, whatever their status, by the `pro-api` job, with
the switches off too.

## Objections to commercial contact

Anyone may object at `/fr/opposition-demarchage`, whether or not they have an account: an e-mail address, a
phone number, the address of a page (or an RPPS or FINESS number), or several of them. An administrator can
record one received another way at `/pro/admin/opposition-demarchage`.

- An address or a number is normalised (case, spaces, `+33` or `0`) and kept as a **keyed hash** only
  (`BLIND_INDEX_KEY`). Nobody can read the list back, and a copy of the database alone does not allow
  numbers to be tried one by one. Changing that key would lose the matches.
- A page is kept by its register's number, without a link to the row: the objection holds if the page leaves
  the register and comes back.
- The form gives the same answer for an address already on the list and for a page that does not exist, so it
  tells nobody who objected.
- Objections are kept without a limit of time, as they have to be to be respected.

**Checking a list.** Before a call or a message, the administrator pastes the list, 5,000 lines at most, in
any column order. The screen answers with the lines to take out and why:

| Reason    | Meaning                                                               |
| --------- | --------------------------------------------------------------------- |
| `email`   | the address objected                                                  |
| `phone`   | the number objected, or a number on the page the line names           |
| `page`    | the page objected, or the line holds a number of a page that objected |
| `removed` | the page was removed or is withheld at the person's request           |

It also lists the lines where it found no address, number or page: they were not checked. A number shared by
a whole switchboard is not taken from a page that objected; give it on its own if it must go. Neither the
list nor the answer is stored; the audit log keeps how many lines were read and taken out.

**This sends nothing**, and a line that stays is not a permission: the rules on commercial contact apply as
well.

## Data

`directory.api_keys`, `directory.api_key_usage`, `directory.api_requests` and `directory.contact_optouts`
(`0079_pro_api.sql`). Only the app's role reads them: neither the import's nor the read-only one.
