# Monitoring

The monitoring tools run on a small server of their own, apart from production, from
[`docker/compose.monitoring.yml`](../docker/compose.monitoring.yml). Nothing there holds
patient data, and a monitoring tool that falls over takes nothing of the site with it. Each
tool is a block of services with its own database and volumes.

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

About 1 GB of RAM covers Umami with room for the system; with another tool on the same server
(error tracking), 2 GB. Disk: roughly 1 GB per million page views.
