# Monitoring

The monitoring tools run on a small server of their own, apart from production, from
[`docker/compose.monitoring.yml`](../docker/compose.monitoring.yml). Nothing there holds
patient data, and a monitoring tool that falls over takes nothing of the site with it. Each
tool is a block of services with its own database, volumes and variables:

| Tool                 | Services                                     | Variables   | Domain (example)  |
| -------------------- | -------------------------------------------- | ----------- | ----------------- |
| Audience measurement | `umami`, `umami-db`, `umami-retention`       | `UMAMI_*`   | `stats.<domain>`  |
| Error tracking       | `bugsink`, `bugsink-db`, `bugsink-retention` | `BUGSINK_*` | `errors.<domain>` |

Both are off in the app until it is given their address (`UMAMI_URL` and `UMAMI_WEBSITE_ID`,
`SENTRY_DSN`): without them no page loads a tracker or a reporter and no request leaves.
The server's size and the deployment they share are under [The server](#the-server).

## Audience measurement (Umami)

Page views and a few aggregate events go to a self-hosted [Umami](https://umami.is)
(cookieless, open source, PostgreSQL). It replaces nothing: before it, the site measured no
audience at all (the owners' page-view counters of claimed pages are separate, see
`apps/web/src/server/stats/page-views.ts`). PostHog was considered and set aside: its
self-hosted stack (ClickHouse, Kafka, Redis, several services) needs far more than a small
server.

### How it works

```
browser ──/pulse.js, POST /api/pulse──▶ app (filters) ──POST /api/send──▶ Umami ──▶ PostgreSQL
```

- **First party only.** The browser loads `/pulse.js` from the site and posts to `/api/pulse`
  on the site: no third-party origin, `script-src 'self'` and `connect-src 'self'` unchanged,
  and the Umami host is never revealed to visitors. `/api/pulse` forwards to Umami server to
  server. Neither path says "analytics" or "umami", which content blockers list.
- **No cookie, nothing stored on the device.** The tracker reads the path, the referrer,
  the screen size and the language, and posts them without credentials.
- **Client tracker, filters on the server.** Collecting from `proxy.ts` would cost no
  JavaScript, but the proxy cannot tell a page view from the RSC fetches and prefetches of
  client-side navigations (Next.js hides their headers from it), misses what a shared cache
  answers, would add a request to every page, and never sees a call button, a suggestion or a
  booking. So a 0.9 KB tracker (gzip) reports what happens in the browser, and the server
  decides what Umami may record, whatever the browser sent
  (`apps/web/src/lib/audience.ts`, `apps/web/src/server/audience.ts`):
  - the **path only**: every query string (search terms, filters, the booking panel's
    parameter) and fragment is dropped; no page title is sent (a search page's would name
    what was searched);
  - **never measured**: the practitioner space and its accounts (everything below `/pro`),
    the appointment page (`/rdv`), the component gallery, the API, and any path holding an
    email address, a phone or another long number (a mistyped address can hold anything);
  - the **referrer's origin only** (`https://www.google.com`), never its path or query, and
    never our own pages;
  - **events with fixed data**: `search` (whether "who" and "where" were filled in, never
    their text), `suggestion` (its kind: listing, establishment, practitioner, place), `call`
    (a click on a phone number), `booking` (the booking panel opened, no id), `country` (the
    country chosen in the header menu), `404`; anything else is dropped;
  - **opt-out**: browsers sending Global Privacy Control or Do Not Track send nothing, and
    the server drops their requests too; so does it with crawlers and headless browsers,
    requests not from our own pages (`Sec-Fetch-Site`) and more than 600 an hour from one
    network;
  - **the IP address is truncated** (IPv4 /24, IPv6 /48) before it leaves the app. Umami uses
    it for the country, region and city and for its session hash (salted anew every month),
    and stores no address.
- **Off by default.** Without `UMAMI_URL` and `UMAMI_WEBSITE_ID` no page loads the tracker,
  `/pulse.js` is a 404 and `/api/pulse` forwards nothing.

### CNIL audience-measurement exemption

The CNIL exempts audience measurement from consent (article 82 of the French Data Protection
Act; CNIL guidelines and recommendation on trackers, 2020, and its list of conditions for
audience measurement tools) when the tool:

| Condition                                                        | Here                                                                                                                                                   |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Is strictly limited to measuring the site's audience             | Page views and six aggregate events, for the publisher alone; no advertising, no profile.                                                              |
| Produces anonymous, aggregate statistics only                    | Umami's reports are aggregates; its session id is a salted hash rotated monthly, never linked to an account or another dataset.                        |
| Is first party, with no cross-site tracking                      | Our origin only; Umami is self-hosted by the publisher, receives no third-party cookie and shares nothing.                                             |
| Does not combine the data with other processing                  | Umami's database is on a separate server and is not joined with the directory, the accounts or the bookings.                                           |
| Limits trackers' lifetime to 13 months and data to 25 months     | No tracker at all is stored on the device; the data is deleted after 25 months (`umami-retention`).                                                    |
| Does not keep the full IP address, geolocates no finer than city | Truncated before it leaves the app; Umami stores country, region and city, never the address.                                                          |
| Informs users and lets them object                               | Every market's privacy policy has an "Audience measurement" section (shown only where the measurement is on); GPC and DNT stop it; objection by email. |

The wording of the privacy policies and this assessment are to be reviewed by the owner
before launch.

### Deploying on Coolify

1. On the monitoring server, create a **Docker Compose** resource from this repository,
   base directory `/docker`, compose file `compose.monitoring.yml`.
2. Set its environment variables:
   - `UMAMI_DB_PASSWORD`: a random password (`openssl rand -base64 24`);
   - `UMAMI_APP_SECRET`: a random secret (`openssl rand -base64 32`);
   - optional `UMAMI_RETENTION_MONTHS` (default 25, never more) and `UMAMI_SALT_ROTATION`
     (`month` by default; `day` counts a visitor again every day).
3. Give the `umami` service a domain, e.g. `https://stats.<domain>` (port 3000). Coolify's
   proxy issues its certificate. Only the dashboard is meant for people; the app reaches
   `/api/send` from its server.
4. Deploy, open `https://stats.<domain>`, sign in with Umami's first account (`admin` /
   `umami`) and **change its password at once**.
5. **Create the website**: Settings, Websites, Add website, name "Apercura", domain the
   host of `APP_URL` (e.g. `apercura.org`). Copy its **Website ID** (a UUID).
6. On the production app, set `UMAMI_URL=https://stats.<domain>` and
   `UMAMI_WEBSITE_ID=<the UUID>`, as **build variables too** (static pages decide at build time
   whether to load `/pulse.js`), then redeploy. The production app's `TRUSTED_PROXY_COUNT` must
   be right (1 behind Coolify's proxy), or visitors' addresses are unknown and Umami counts
   everyone as one visitor of the app's server.
7. Check: open the site, then Umami's realtime view. With GPC on in the browser, nothing
   appears.

### Retention

Umami keeps everything forever by default. The `umami-retention` service deletes, at start and
then daily, the events, event data, sessions and session data older than
`UMAMI_RETENTION_MONTHS` (25). It logs one line a day.

### Backups

The data is a convenience, not a record: losing it loses history, nothing else. A daily
`pg_dump` is enough, e.g. a Coolify scheduled task on the `umami-db` service:

```sh
pg_dump -U umami -d umami -Fc > /var/lib/postgresql/data/umami-$(date +%F).dump
```

copied off the server (Coolify's S3 backups of the database volume, or the provider's
snapshots). Keep backups no longer than the retention allows (25 months at most; a few weeks
is plenty). To restore: `pg_restore -U umami -d umami --clean <file>`.

### Resources

| Service           | Memory limit | Typical use                      |
| ----------------- | ------------ | -------------------------------- |
| `umami`           | 512 MB       | 200 to 300 MB (Next.js, Node 22) |
| `umami-db`        | 256 MB       | 50 to 150 MB                     |
| `umami-retention` | 64 MB        | a few MB, one query a day        |

## Error tracking

The app reports its errors to a self-hosted [Bugsink](https://www.bugsink.com),
which speaks Sentry's protocol: the app uses the official Sentry SDK for
Node.js on the server, and no third-party service is involved. Everything is
**off unless `SENTRY_DSN` is set** in the app's environment: no SDK started, no
browser reporter served, no request sent anywhere, no cost.

### What is reported

| Where                        | What                                                                                                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web app (`service: web`)     | Errors of route handlers, server components, server actions and the proxy (Next.js `onRequestError`), unexpected tRPC errors (the error formatter), a failed start-up check. |
| Browser (`runtime: browser`) | Uncaught errors and unhandled rejections of the pages, relayed by the app (below).                                                                                           |
| Jobs (`service: jobs`)       | A `jobs:tick` run that throws (`job` tag: the sub-job).                                                                                                                      |
| Import (`service: etl`)      | An import that throws, or ends with exit code 1 (`ETL_FAILED`, `command` tag). A blocked import (2) or a missing list (3) is an operator's decision, not an error.           |

Every error is sent (no sampling); traces are off unless
`SENTRY_TRACES_SAMPLE_RATE` is set (keep it at 0.01 to 0.05). Each report is
tagged with the release (`SOURCE_COMMIT`, the commit the image was built from)
and the environment (`SENTRY_ENVIRONMENT`, default `production`). The variables
are listed in [configuration.md](configuration.md#error-tracking).

### Privacy by design

Apercura holds health data: an error report must never carry any. The SDK's
own collection is turned off (SDK 11's `dataCollection`, what
`sendDefaultPii: false` was: no user, cookies, headers, query strings, bodies,
query data, local variables or source lines), its default integrations are
left out (no breadcrumbs of console lines or requests), and every report goes
through one scrubber (`packages/monitoring/src/scrub.ts`), which rebuilds it
from an allowlist:

- **messages** are kept only when they are a business code (`SLOT_TAKEN`) or a
  JavaScript engine's message about code (`Cannot read properties of undefined
  (reading 'slots')`); any other becomes `[redacted]`, followed by the error's
  PostgreSQL or Node.js code (`[redacted] (23505)`): the rule the app's logs
  already follow (`describeError`);
- **URLs** lose their query string (so `quoi`, `ou` and any search term), their
  fragment and every path segment that is not a static segment of the app's
  routes: `/fr/praticien/camille-exemple-19999990013?quoi=…` is reported as
  `/fr/praticien/:x`;
- **stack frames** keep file, function, line and column only;
- **no breadcrumbs, no `extra`, no user**; the IP address is set to none, and
  only a few tags (`service`, `route`, `trpc_path`…) and contexts (runtime, OS,
  browser name and major version) remain.

The unit tests (`packages/monitoring/src/*.test.ts`) put a patient's name,
email, phone number, an appointment note, a session token and an RPPS number in
every field of an event and check that none survives.

### The browser

The pages do not load Sentry's browser SDK (some 70 KB of JavaScript). When
error tracking is on, `/theme.js`, which every page already loads, carries a
reporter of 976 bytes (428 gzip): on an uncaught error or rejection it posts
the error's class, message, stack and the page's path (no query string) to
`/api/monitoring/error`, on the site's own origin, without cookies or referrer,
five reports per page at most. The route refuses cross-site posts and bodies
over 8 KiB, allows 10 reports a minute per client (counted by a keyed hash of
its address, never the address) and 120 in all, drops reports whose stack has
no frame of ours (extensions), scrubs the event and forwards it to the DSN after
answering. So the Content-Security-Policy keeps `connect-src 'self'`, the DSN
stays on the server, ad blockers do not drop reports, and Bugsink only ever
sees the app server's address. `SENTRY_BROWSER_ERRORS=false` turns the browser
part off.

### Deploying on Coolify

1. Add the server to Coolify (**Servers > Add**), or use the app's Coolify
   instance with the new server as a destination.
2. The **Docker Compose** resource is the one Umami runs in (the repository,
   branch `main`, **base directory** `/docker`, **Docker Compose location**
   `/compose.monitoring.yml`): one resource for both tools.
3. **Domain**: on the `bugsink` service, `https://errors.example.org:8000`
   (Coolify's proxy serves HTTPS with a Let's Encrypt certificate and forwards
   to the container's port 8000). Point the DNS record (`A`/`AAAA`) of
   `errors.example.org` at the server first.
4. **Variables** (in Coolify, not in a file):

   | Variable                   | Value                                                                                                               |
   | -------------------------- | ------------------------------------------------------------------------------------------------------------------- |
   | `BUGSINK_SECRET_KEY`       | `openssl rand -base64 50`                                                                                           |
   | `BUGSINK_DB_PASSWORD`      | `openssl rand -hex 24`                                                                                              |
   | `BUGSINK_BASE_URL`         | `https://errors.example.org` (no trailing slash): Bugsink writes it into the DSNs                                   |
   | `BUGSINK_CREATE_SUPERUSER` | `you@example.org:<a long password>` for the first start; empty it once signed in                                    |
   | `BUGSINK_RETENTION_DAYS`   | Optional, default `30`: what the privacy policies state; change both together                                       |
   | `BUGSINK_EMAIL_HOST`…      | Optional: an SMTP server for alert emails (`BUGSINK_EMAIL_HOST_USER`, `…_PASSWORD`, `…_PORT`, `BUGSINK_FROM_EMAIL`) |

   `BUGSINK_BEHIND_HTTPS_PROXY` stays `true` (the default) behind Coolify.
5. **Deploy.** Bugsink applies its migrations on start; the `bugsink`
   container turns healthy when `/health/ready` answers.

Without Coolify: the same variables in an env file,
`docker compose -f docker/compose.monitoring.yml --env-file monitoring.env up -d`,
and a reverse proxy with HTTPS in front of the `bugsink` container's port 8000 (it publishes
no port on the host).

### Creating the project and the DSN

1. Sign in at `https://errors.example.org` with the superuser, then empty
   `BUGSINK_CREATE_SUPERUSER` and redeploy.
2. **Teams > New team** (e.g. `apercura`), then **Projects > New project**
   (e.g. `apercura`, one project for the app, the browser, the jobs and the
   import: the `service` and `runtime` tags tell them apart).
3. In the project's **Settings**, copy the **DSN**
   (`https://<key>@errors.example.org/<id>`). Its retention count (10,000 events
   by default) can stay.
4. In the **app's** runtime environment (on the server for the default
   deploy, or the app's Coolify resource), set `SENTRY_DSN` to it and
   redeploy. The app, the scheduler and the import read it; `SOURCE_COMMIT`
   (the commit, the release of the reports) is baked into the image by the
   deploy workflow, by `docker/deploy-vps.sh`, and by Coolify when **Include
   Source Commit in Build** is on in the resource's settings.
5. Check with a report such as the pages send (its stack must name the
   site's own origin, as a real one does); it shows up in the project within
   seconds, as `TEST_REPORT` on `/fr`:

   ```sh
   curl -i -X POST https://<APP_URL host>/api/monitoring/error \
     -H 'content-type: application/json' \
     -d '{"kind":"error","type":"Error","value":"TEST_REPORT","path":"/fr","stack":"at test (https://<APP_URL host>/_next/static/chunks/test.js:1:1)"}'
   ```

   `202` means accepted; `404` means `SENTRY_DSN` is not set in the app.

Alerts: in the project's **Alerts**, add the email (or a webhook) to be told of
new issues and regressions.

### Retention

`bugsink-retention` deletes the events older than `BUGSINK_RETENTION_DAYS`
(30 days) once a day, and each project keeps at most its retention count of
events within that, the oldest deleted first. The privacy policies of every
market and `docs/legal/records-of-processing.md` state 30 days: change them
together. Should a report hold personal data despite the scrubber, delete the
event (or its issue) at once in Bugsink, and fix the scrubber.

### Backups

The reports are short-lived and rebuildable (the next error reports again):
backing them up is optional. What is worth keeping is the configuration (users,
teams, projects, their DSNs and alert rules), all in the `bugsink` database:

- under Coolify, a **Scheduled Task** on `bugsink-db`, e.g. daily:
  `pg_dump -U bugsink -Fc bugsink > /var/lib/postgresql/backup.dump`, copied off
  the server with the rest of your backups; or Coolify's S3 backups if you
  manage the database as a Coolify database instead;
- without Coolify: `docker compose -f docker/compose.monitoring.yml exec -T bugsink-db pg_dump -U bugsink -Fc bugsink > bugsink.dump`.

Restore with `pg_restore -U bugsink -d bugsink --clean` into a fresh
`bugsink-db`, then start `bugsink`. Losing the database only means recreating
the project: the app keeps working without a tracker, and a new DSN is one
variable to change.

### Upgrades

The image is pinned (`bugsink/bugsink:2.7.1`, `postgres:18.7-alpine`). To
upgrade Bugsink, read its changelog, change the tag of both `bugsink` services
and redeploy: migrations run on start. A major PostgreSQL upgrade needs a dump
and restore.

### Resources

| Service             | Memory limit | Typical use                          |
| ------------------- | ------------ | ------------------------------------ |
| `bugsink`           | 448 MB       | about 310 MB (web server and worker) |
| `bugsink-db`        | 192 MB       | about 30 MB                          |
| `bugsink-retention` | 128 MB       | a few MB, one command a day          |

About 768 MB at most, 350 MB in practice. Bugsink handles thousands of events a minute on one
core; Apercura sends a few a day when all is well. Disk: a few hundred MB for months of
reports.

## The imports' status

Nobody can read production's database or its logs, so the app publishes what the imports and
the release tasks recorded at **`GET /api/status/imports`** (#382): every release task the
runner attempted (state, attempts, failures, interruptions, its last attempt's times and exit
code, the class of a failure, the guard and the measure that blocked it), and each import
source's last run (status, times, the names of the guards that failed, the lists left out and
the stage they failed at). JSON, `Cache-Control: no-store`; 503 `{ "status": "unavailable" }`
without a database, never saying why. Linked from nowhere, and safe to publish: no message,
command, file, URL, host or row of data is in it. What each field means, and how to read a
blocked or given-up task with it: [data import, "Reading production's state"](./data-import.md#reading-productions-state).

```sh
curl -s https://apercura.org/api/status/imports | jq '.releaseTasks[] | select(.state != "succeeded" and .state != "skipped")'
curl -s https://apercura.org/api/status/imports | jq '.imports[] | select(.source == "es")'
```

It is a read, not an alert: the scheduler's exit codes and the error tracking above
([What is reported](#what-is-reported)) still tell a failure as it happens.

## The server

| Tool                 | Memory limits            | Typical use   |
| -------------------- | ------------------------ | ------------- |
| Audience measurement | 832 MB (512 + 256 + 64)  | 250 to 450 MB |
| Error tracking       | 768 MB (448 + 192 + 128) | about 350 MB  |
| Both                 | 1.6 GB                   | 600 to 800 MB |

A VPS with **2 GB of RAM**, 1 or 2 vCPUs and 20 GB of disk runs both, with room for the system
and Coolify's proxy; with one tool, 1 GB is enough. The two tools share nothing but the
server: separate databases (PostgreSQL 17 for Umami, 18 for Bugsink), separate volumes,
separate retention tasks.

Coolify deploys the whole file as **one Docker Compose resource**, and every `${VAR:?}` of it
must be set, so both tools' variables are required (`UMAMI_DB_PASSWORD`, `UMAMI_APP_SECRET`,
`BUGSINK_SECRET_KEY`, `BUGSINK_DB_PASSWORD`, `BUGSINK_BASE_URL`). To run one tool only, delete
the other's block of services and its volume in a copy of the file. Each tool gets its own
domain (`stats.<domain>` on `umami` port 3000, `errors.<domain>` on `bugsink` port 8000), with
the DNS records pointed at the server first; Coolify's proxy issues the certificates.
