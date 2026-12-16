# Security review

Review of the whole application before booking opens to patients (issue #31):
authentication and sessions, authorization of every procedure and route
handler, patient data handling, web hardening, rate limiting and abuse, and
infrastructure. Patient booking data is health data: it is encrypted at the
application level and production must run on an HDS-certified host.

- **Scope**: `apps/web` (Next.js app, tRPC, route handlers, proxy),
  `packages/core/src/crypto`, `packages/db` (schema, migrations, grants),
  `packages/etl`, `docker/`, `clevercloud/`, CI workflows.
- **Method**: code reading against the plan's security sections, checks on a
  production build (headers, CSP, Host handling, nonce coverage of partially
  prerendered pages), dependency audit (`bun audit`), and new automated tests
  for every fix. Synthetic data only.
- **Not covered**: an external penetration test, the hosting provider's
  controls, and the legal documents (DPIA, processing records, contracts).
  See [Recommendations](#recommendations).

## Threat model

| Asset                                          | Where                                                                   | Main threats                                                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Patient identity and contact, appointments     | `care.appointments` (encrypted fields), outbox, emails, calendar feeds  | Reading by an outsider, a former team member or the host; leaks through logs, errors, emails, URLs |
| Practitioner accounts and their second factors | `directory.user`, `session`, `two_factor`, `passkey`, `account`         | Credential stuffing, session theft, second-factor bypass, account takeover by an impostor          |
| Claims and identity documents                  | `directory.claims`, `claim_documents` (encrypted in S3)                 | Impostor claiming a page, document leak, IDOR between claimants                                    |
| Master, data and blind-index keys              | Environment (`ENCRYPTION_KEYS`, `BLIND_INDEX_KEY`), `organization_keys` | Key disclosure, inability to rotate after a disclosure                                             |
| Directory integrity and public pages           | `directory.*`, cached pages                                             | Cache poisoning, XSS through imported or owner-provided text, defacement through the import        |
| Availability of booking                        | Public tRPC procedures, auth endpoints                                  | Bots holding slots, email flooding, oversized bodies, brute force                                  |

Actors: anonymous visitors and bots; patients (no account, email code and
opaque manage token); practitioners and their assistants (password plus TOTP
or passkey, or Pro Santé Connect); platform administrators (claims and
reports, **no access to patient data**); the operator and the HDS host
(database, backups, environment); third parties that receive data by design
(SMTP provider, the calendar provider reading a feed, the map tile server).

Trust boundaries: the browser and the app (CSP, same-origin writes, cookies);
the app and PostgreSQL (one role per component: app, import, read-only); the
`phi` module and the rest of the app (the only decryption path, audited); the
HDS perimeter and outgoing email (minimal content).

## What was verified and holds

- **Second factor everywhere patient data is reachable.** The app trusts its
  own `session.mfaVerifiedAt`, set only by TOTP, backup code, passkey with user
  verification or Pro Santé Connect; the sign-in methods that would skip it
  (magic link, email OTP, password reset, other OAuth providers, ID-token
  sign-in, `trustDevice`) are disabled or refused. Every tRPC procedure, the
  upload and download route handlers and the account export check it again,
  never the proxy. The calendar feed is the one exception by design: a
  256-bit bearer URL for calendar apps, initials only by default.
- **Authorization.** Membership and the platform administrator flag are read
  from the database on each call; the client's `activeOrganizationId` is
  ignored; every agenda, calendar, team, profile and audit query is scoped by
  the organization read from the database (integration tests cover
  cross-organization refusals). Assistants cannot edit pages or settings;
  only owners open the agenda, manage the team and read the access log.
  Platform administrators carry no organization.
- **Patient data.** Only `server/phi` decrypts patient fields, and it inserts
  the audit row in the same transaction first. The Biome rule catches static,
  dynamic and relative imports and re-exports of the crypto package. Outbox
  rows hold ids only; patient emails carry no specialty and no reason; manage
  tokens travel in the URL fragment and in POST bodies; blind indexes use an
  HKDF key per organization; the purge erases identity, contact, blind
  indexes and token hashes, audited.
- **Abuse.** ALTCHA proofs are verified server side, signature before any
  work, and burnt once used; holds, codes, resends, manage links, claims,
  reports, removal requests and suggestions are rate limited; revalidation
  requests are HMAC-signed with a ±5 minute window; the jobs endpoint compares
  its bearer secret in constant time.
- **Web.** `?suite=` is parsed against an allowlist of typed routes; Better
  Auth checks `callbackURL` against `trustedOrigins`; raw SQL is limited to
  constant fragments; the only `dangerouslySetInnerHTML` is JSON-LD; uploads
  are sniffed by magic bytes, photos re-encoded by sharp without metadata
  under random keys, claim documents encrypted before storage in a private
  bucket and served on demand with `nosniff` and a sandboxed policy. A
  production build answers 400 to a `Host` or `X-Forwarded-Host` it does not
  serve, and the proxy redirects any other host to `APP_URL`; per-request
  pages are `private, no-store`.
- **Practice sites** (`FEATURE_PRACTICE_SITES`). Owner text reaches HTML through one escaping
  template (`server/practice-site/html.ts`, tested against markup, attributes and `</script>` in the
  structured data), under a policy that allows no script, form or frame. Only an owner of the
  organization, with the second factor, can read a draft, save, publish or download; the database
  decides between two owners who want one address. Addresses that could pass for the instance, an
  authority or an emergency service are refused, as are the `--` of encoded names. On the hosts of
  `PRACTICE_SITE_DOMAIN` the proxy picks the file served from a fixed list, never from the request,
  and answers nothing else, so a page there cannot reach the API on its own origin; the app's
  cookies name no domain and never go to them. Hostile `Host` values are unit-tested
  (`src/proxy.test.ts`).
- **Pages managed by their structure** (`FEATURE_STRUCTURES`). A structure's organization holds the
  same roles as a practice's, so the separation is in one place: `memberProcedure` refuses a
  structure unless a procedure says it serves one, and the upload and feed routes refuse it too. Its
  claim always ends with an administrator, after a call to a number of the register or the code of a
  letter to its address (below); a link with a practitioner is a line on two pages and is read by no
  access check. Any takeover of a claimed page, a practitioner's included, now cancels the open
  invitations of the former team.
- **Claims by post** (`FEATURE_CLAIM_BY_POST`, [claim-by-post.md](./claim-by-post.md)). The address is
  the register's, never one a person gave. The code is 8 characters of 23 (about 36 bits), refused
  after 5 wrong answers counted under a row lock. It is kept as an HMAC under a key derived from
  `BLIND_INDEX_KEY`, bound to its letter, plus, until the letter is posted, a copy under the platform
  key: a copy of the database alone does not let anyone guess codes offline, the database with the
  app's environment does. Both go when the letter ends, 30 days after it was posted at the latest (a
  letter nobody prints waits until it is cancelled). Administrators read the codes they print: each
  print is audited, and nobody handles the letter of their own claim. The code verifies a
  practitioner's claim alone; a structure's still needs its document and an administrator.
- **Infrastructure.** The image is multi-stage, runs as `node`, holds no
  secret (built with `SKIP_ENV_VALIDATION`, `.env*` excluded from the
  context); the self-hosted stack publishes the app only, on 127.0.0.1; the
  bucket is private and the app's S3 key is limited to it.

## Findings

Severity: **High** (exploitable, patient data at stake), **Medium**
(exploitable with conditions, or a control missing), **Low** (defense in
depth, hard to exploit), **Info** (hardening, no direct impact).

| #    | Severity | Finding                                                                                                                                                                                                                                                      | Status   | Fix              |
| ---- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ---------------- |
| H-1  | High     | Private calendar feeds survived a change of owner: after a contested claim (page taken over from an impostor) or an owner handing the practice over and deleting their account, the previous owner's feed URL kept serving patients' names and appointments. | Fixed    | f71edef          |
| M-1  | Medium   | No Content-Security-Policy, HSTS, `X-Content-Type-Options`, `Permissions-Policy` or framing protection on pages and API answers (only a few routes set headers of their own).                                                                                | Fixed    | ea699e4          |
| M-2  | Medium   | Raw SMTP error messages were stored in `care.outbox.last_error`, readable by the read-only role. SMTP replies quote the recipient, so a patient's email address could sit there in clear.                                                                    | Fixed    | f25f243          |
| M-3  | Medium   | Request bodies were buffered whole before any size check on unauthenticated endpoints (`/api/auth/*`, `/api/revalidate`, `/api/trpc`), and uploads sent without `Content-Length` were read without limit: memory exhaustion with one request.                | Fixed    | ee586fe, cc3d46a |
| M-4  | Medium   | A master key could not be retired: nothing re-wrapped the practices' data keys or re-encrypted platform-key data, so after a key disclosure the old key had to stay listed forever.                                                                          | Fixed    | ca37c1f          |
| M-5  | Medium   | Outgoing mail did not require TLS: an `smtp://` URL was used as given, so codes, appointments and sign-in links could travel in clear to a server without STARTTLS (or after a downgrade).                                                                   | Fixed    | #63              |
| M-6  | Medium   | Deleting an account that closed a practice holding booking data failed on foreign keys (calendars and data keys restrict the organization), and nothing defined what happens to its patients, feeds and keys.                                                | Fixed    | #63              |
| L-1  | Low      | Only the booking mutations checked `Sec-Fetch-Site`; every other mutation and the uploads relied on `SameSite=Lax` cookies alone, which do not stop a sibling subdomain of a shared hosting domain.                                                          | Fixed    | ee586fe          |
| L-2  | Low      | Unexpected errors (database errors) reached the client with their message in production, and were not logged at all.                                                                                                                                         | Fixed    | 5e5d801          |
| L-3  | Low      | Sign-in attempts were limited per IP only (a botnet spreads thin, a hospital shares one address); sign-up and verification emails had no limit per address (plan: 3 a day).                                                                                  | Fixed    | 8335e65          |
| L-4  | Low      | Sessions had a 12-hour idle expiry but no absolute lifetime: a session in daily use, and its second-factor proof, never ended.                                                                                                                               | Fixed    | 8335e65          |
| L-5  | Low      | A signed revalidation request could be replayed within its 5-minute window (cache stampede).                                                                                                                                                                 | Fixed    | cc3d46a          |
| L-6  | Low      | The import downloaded the FINESS file from a URL taken from the data.gouv.fr API answer without checking its host, and its outgoing requests had no timeout.                                                                                                 | Fixed    | 1b3f3da          |
| L-7  | Low      | The app's configuration check accepted secrets of any length in production, and a missing `BETTER_AUTH_SECRET` was only caught by Better Auth at the first request.                                                                                          | Fixed    | f745189          |
| L-8  | Low      | The development compose file published PostgreSQL, MinIO and Mailpit, with well-known passwords, on every interface.                                                                                                                                         | Fixed    | f745189          |
| L-9  | Low      | Practitioner sessions stored the client's raw IP address, readable (with the user agent) by the read-only role.                                                                                                                                              | Fixed    | #63              |
| L-10 | Low      | Error reports and removal requests were never deleted, although the privacy policy limits them to the time needed.                                                                                                                                           | Fixed    | #63              |
| L-11 | Low      | Better Auth's sign-in rate limiter stored the raw client IP in its keys (`{ip}\|{path}`), and neither rate-limit table was ever purged.                                                                                                                      | Fixed    | #66              |
| L-12 | Low      | A confirmed removal kept the whole practitioner row, refreshed by every import, with its places, qualifications, page and owner content, although the privacy policy said only the RPPS number stays.                                                        | Fixed    | #116             |
| I-1  | Info     | JSON-LD escaped `<` only; `>`, `&`, U+2028 and U+2029 are now escaped too.                                                                                                                                                                                   | Fixed    | d2165d4          |
| I-2  | Info     | No automated check that every procedure keeps its middleware, that the decryption boundary holds beyond Biome, or that the database roles stay narrow.                                                                                                       | Fixed    | 5e5d801, be6793c |
| I-3  | Info     | `bun audit`: one moderate advisory (esbuild ≤ 0.24.2 development server) in development tools only (`drizzle-kit`, `vitest`); production dependencies are clean. CI now fails on any production advisory and on high or critical ones anywhere.              | Accepted | f745189          |
| I-4  | Info     | `GET /api/pro/claims/{id}/psc` records the Pro Santé Connect result (a state change on GET). It only re-reads the caller's own linked identity for their own claim and is idempotent.                                                                        | Accepted | —                |
| I-5  | Info     | Claim documents open inline under a `sandbox` policy; Chrome does not render PDFs in a sandboxed document. Serving PDFs as attachments would keep the policy and work everywhere.                                                                            | Open     | —                |
| I-6  | Info     | Audit logs are append-only for the app role, so the planned one-year retention could not be applied by the app: nothing deleted older rows.                                                                                                                  | Fixed    | #63              |

### Details of the fixes

- **Headers and CSP** (`apps/web/src/lib/security-headers.ts`, `proxy.ts`,
  `next.config.ts`). Every response: `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin` (`no-referrer` on
  `/rdv`), `X-Frame-Options: DENY` (except on the one path below), a
  `Permissions-Policy` that turns off every powerful feature but geolocation
  on our origin and passkeys,
  `Cross-Origin-Opener-Policy: same-origin`, and HSTS (two years, subdomains)
  in an HTTPS production build. API answers: `default-src 'none'` and
  `Cross-Origin-Resource-Policy: same-origin`. Pages, from the proxy:
  - the practitioner space and `/rdv` (rendered per request) get a fresh
    nonce: `script-src 'self' 'nonce-…' 'sha256-…'`. Next.js puts the nonce on
    its inline scripts; the prerendered shell keeps one React timing script,
    allowed by its hash (pinned by a test against the React build Next.js
    ships). `'strict-dynamic'` is left out because the shell's `<script src>`
    tags are prerendered without a nonce;
  - cached public pages get `script-src 'self' 'unsafe-inline'`: their
    inline data scripts are prerendered and cannot carry a per-request nonce,
    and no user-provided HTML is rendered there;
  - both: no `eval` outside development, `object-src`, `base-uri`,
    `frame-src` and `frame-ancestors` `'none'`, `form-action 'self'`,
    `worker-src 'self' blob:` (MapLibre's worker file, ALTCHA's blob worker),
    and the map style's origin in `connect-src` and `img-src`;
  - the practitioner space alone has `frame-src 'self'`, for the share kit's preview of the card
    below. Other sites still cannot frame it.

  **One exception to the refusal of framing**, for two frames: `/{prefix}/widget/praticien/{slug}`,
  the card practitioners embed on their own site, and `/{prefix}/widget/commune/{department}[/{town}]`,
  the list a town embeds, have no `X-Frame-Options` and `frame-ancestors *`. Both headers follow one
  pattern (`WIDGET_PATH`), anchored at both ends: a market's prefix, then the path with well-formed
  slugs and nothing below them. Clickjacking has nothing to take there: the documents have no form, no
  session, no cookie and no script (`default-src 'none'` with their inline style only), they repeat
  facts of the public pages, and their links open a new tab or dial a number. Booking asks for health information and stays on the pages nobody may frame, where the patient sees the
  address. `security-headers.test.ts` matches the rules as Next.js does on neighbouring paths, and
  `e2e/widget.spec.ts` has another site frame the card, then fail to frame the public page, the
  appointment page, the practitioner space and the home; `e2e/commune-widget.spec.ts` does the same
  with a town's list, its directory page and the page that prepares its code. That last page alone
  among the cached ones may frame our own documents (`frame-src 'self'`), to preview the list.

  The sign-up and registry-email pages now answer per request
  (`PerRequest`), so the whole practitioner space carries a nonce. An e2e
  spec loads every page type and fails on any CSP violation.
- **Cross-site writes and body caps** (`server/http/same-origin.ts`,
  `server/http/body.ts`): POSTs to tRPC and the upload routes need
  `Sec-Fetch-Site: same-origin` (or `none`), or an `Origin` of the app;
  bodies are read up to a cap (64 KB auth and revalidation, 512 KB tRPC, the
  file size plus 64 KB for uploads) and refused with 413 beyond.
- **Errors** (`trpc/error-redaction.ts`): outside development, an
  `INTERNAL_SERVER_ERROR` reaches the client as that code only, without stack;
  the server logs the procedure path, the error class, its SQLSTATE or Node
  code and the first frame of our code, never the message nor the input.
  Business errors keep their codes.
- **SMTP errors** (`server/mail/error-summary.ts`): the outbox stores and the
  logs print `Error EENVELOPE SMTP 450 on RCPT TO`, never the reply text.
- **Calendar feeds** (`server/booking/feeds.ts`): all feeds of a practice are
  revoked when a contested claim takes it over and when its owner hands it to
  a member before deleting their account. The new owner issues a new link.
- **Auth** (`server/auth/policy.ts`): 10 sign-in attempts per address per
  15 minutes, 3 sign-ups and 3 verification emails per address per day (keyed
  hashes in `rate_limits`), on top of Better Auth's per-IP limits; a session
  ends 7 days after its creation, however active.
- **Key rotation** (`server/keys/rotation.ts`, `jobs:tick rotate-keys`):
  re-wraps every data key, re-encrypts reports, removal requests, messages and claim
  documents with the active master key; idempotent. The procedure is in
  [self-hosting](self-hosting.md#key-rotation).
- **Revalidation**: a verified signature is burnt in `rate_limits` for
  15 minutes; a replay is answered 200 without revalidating anything.
- **Import**: the FINESS resource must be HTTPS on `data.gouv.fr` or a
  subdomain; JSON requests time out after 30 s, geocoding after 10 min, a
  download that stalls for 2 min is retried.
- **Retention and transport (issue #63)**:
  - _Access logs_ (`care.purge_audit_events()`, migration 0016; `server/retention.ts`):
    `jobs:tick audit-log` deletes rows of both audit logs older than
    `AUDIT_LOG_RETENTION_MONTHS` (12 by default, 6 at least, enforced by the function too)
    through a `SECURITY DEFINER` function owned by the migration role, with a fixed
    `search_path` and a cutoff computed from the server clock. Only `apercura_jobs`
    (`DATABASE_URL_JOBS`), a role with no table privilege, may call it; the app role stays
    append-only and gets `permission denied`.
  - _Session IPs_ (`server/auth/client-ip.ts`, `auth/index.ts`): Better Auth's session hooks
    store the IPv4 /24 or IPv6 /48 network only; migration 0016 truncates the rows stored
    before with the same rule (`directory.truncate_ip`, compared with the app's by a test) and
    revokes the read-only role's grant on `ip_address` and `user_agent`. Rate limits read the
    request's address through their own keyed hashes and are unchanged.
  - _Reports and removal requests_ (`jobs:tick requests`): deleted 6 and 12 months after they
    were closed (`REPORT_RETENTION_MONTHS`, `REMOVAL_REQUEST_RETENTION_MONTHS`); a confirmed
    objection deletes its request, the reports and the page at once and keeps only the
    suppression (issue #116, below).
  - _Closing a practice_ (`booking/closure.ts`): in the account deletion's transaction, under
    the practitioners' booking locks, the calendars stop taking bookings, their feeds are
    revoked, live holds expire, upcoming appointments are cancelled by the practice with the
    usual patient email (proved addresses only) and the team loses access. `jobs:tick
    closures` then deletes every booking row, then the data keys, then the organization, once
    the outbox holds no email of the practice (24 hours at most). Audit rows carry no foreign
    key and stay until their own retention.
  - _SMTP_ (`server/mail/smtp-options.ts`, `smtp-check.ts`): in production `smtps://` is
    implicit TLS and `smtp://` gets `requireTLS`, certificates verified, TLS 1.2 at least; a
    URL that sets TLS options is refused by the environment check, the jobs and the
    transport, and the app refuses to start against a server that cannot do STARTTLS.
    `SMTP_ALLOW_INSECURE=true` lifts this for a local catcher only.
- **Owner experience (issue #92)**:
  - _"I am this practitioner" contact requests_ (`server/contact-requests/service.ts`,
    `trpc/routers/practitioner-contact.ts`, `directory.practitioner_contact_requests`, migration
    0022): public, same-origin writes only, 5 an hour per client (the GDPR forms' budget), a
    self-hosted ALTCHA proof of work burnt after one use, a honeypot, plain text with markup
    refused. The name, professional email, phone and message are one ciphertext under the
    platform key (AAD `practitioner_contact_requests.content_enc.<id>`, re-encrypted by
    `rotate-keys`); the row only says which page, when and its status. A claimed page refuses
    the form (the claim's contest is the way); nothing here grants access to a page. Only
    platform administrators list (without the personal fields), decrypt (audited
    `contact_request.decrypt`) and move a request (audited `contact_request.status`). The
    requester's acknowledgment is fixed text, never what was typed, and at most 3 a day per
    address (`emailRateLimitKey`), so the form cannot relay messages or flood a third party.
    `jobs:tick requests` deletes a request `CONTACT_REQUEST_RETENTION_MONTHS` (12) after its
    last change, whatever its status. The import role has no access to the table.
  - _Admin alerts_ (`server/admin-alerts.ts`, `directory.admin_alerts`): a count and a link to
    the queue, never a name or an address, to `ADMIN_NOTIFY_EMAIL` (default
    `LEGAL_CONTACT_EMAIL`); one email per queue every `ADMIN_ALERT_INTERVAL_MINUTES` at most,
    the slot taken under a row lock, so a flood of submissions sends one email. Instants travel
    as PostgreSQL text so the high-water mark never loses its microseconds.
  - _Page statistics_ (`server/stats/page-views.ts`, `api/page-views/[id]`,
    `directory.page_view_days`): claimed pages only, one counter per page and day, no other
    column. The public page stays static and cached; an empty `fetch` (`credentials: "omit"`,
    `referrerPolicy: "no-referrer"`) counts after the response, which is the same 204 whether
    the view counted or not. Not counted: requests without `Sec-Fetch-Site: same-origin`
    (other sites, scripts, old browsers), prefetches, crawler, preview, monitor and headless
    user agents, Global Privacy Control and Do Not Track, and any visitor whose address is
    unknown (no trusted proxy). Inflation is bounded in memory only: the client address (IPv4,
    or the IPv6 /48) becomes an HMAC under a random key held by the process and replaced every
    day (so buckets cannot be linked to an address or across days), one view per page and
    bucket every 30 minutes, 30 an hour per bucket; once the map is full, new buckets stop
    counting rather than evicting the windows already there. Kept `PAGE_VIEW_RETENTION_MONTHS`
    (13). Only the page's owner and practitioner members read them (`stats.page`, page read
    permission), and only the views counted since their own claim was verified (a page that
    changes hands does not show the former owner's figures); online bookings per week are
    counts of the practice's own appointments.
  - _Withheld pages_: the "I am this practitioner" form answers `NOT_FOUND`, like an unknown
    page, for a page withheld by an objection.
  - _Share kit and badge_: the QR code files are drawn in the browser (no request); the poster
    is the browser's print of a page of the practitioner space; the badge
    (`/badges/apercura-{locale}.svg`) is a static, prerendered SVG with no script, link, font
    or image of its own, served with `Cross-Origin-Resource-Policy: cross-origin`, a sandboxed
    `default-src 'none'` policy and no cookie; the snippet is a plain link and image with
    `referrerpolicy="no-referrer"`, its attributes escaped.
  - _Button and card for other sites_: a link with an inline style, and an `<iframe>` without a
    referrer, a permission (`allow`) or a tracking parameter. Values are escaped in the snippets
    and in the card. The card shows nothing the public page does not, for claimed and published
    pages only; any other page answers one 404 that names nobody. It leaves with the page, on the
    same cache tags. Nothing is counted or logged beyond an ordinary request.
  - _A town's list for other sites_: the same frame with the counts of a town's lists, its pharmacies
    on duty as the public pages give them and the emergency numbers. Values are escaped in the frame
    and in the snippets; a place is named by its slugs or, for the snippets (`search.townEmbed`), by
    its id among the market's, rate limited per client. The only names are a rota's pharmacies.
  - _Opt-out_: the "Is this you?" block and the claim page link to the GDPR art. 21 objection
    for every page; a claimed page sends its owner to the editor's removal. Both end in a
    `directory.suppressions` row (`FR`, `RPPS`) that every import honours (ETL integration
    test: hidden while checked, only the suppression left through two imports, the page back
    once it is withdrawn).
- **Messages with patients (`FEATURE_PATIENT_MESSAGES`, off by default, [patient-messages.md](patient-messages.md))**:
  - _Data_: free text about an appointment, the most sensitive the platform may hold; certified
    hosting is a condition of the switch. Encrypted with the organization's data key, bound to its
    row (`appointment_messages.text_enc.<id>`); only `server/phi` decrypts it, with an audit row
    that names the appointment and counts in the volume alert. Nothing is granted to the import nor
    to the read-only role, not even that a conversation exists.
  - _Rights_: the patient has the manage link of their appointment and nothing else; the practice
    has the rights it has on the appointment, checked on every call with the organization of the
    membership and, for a locum, the dates of the access. Another practice gets `NOT_FOUND`.
  - _Wrong address_: an address the practice typed and nobody confirmed has no conversation. Whoever
    holds a forwarded manage link reads the messages, as they already see the appointment.
  - _Alerts_: neither the notification nor the e-mail holds a name or a word of a message.
  - _Abuse_: 10 messages an hour per address and practice, 200 a conversation, one alert until it is
    read, and the practice can close it. Text is printed as text: no markup, no link.
- **Waiting list (`FEATURE_WAITLIST`, off by default, [self-hosting.md](self-hosting.md#waiting-list))**:
  - _Data_: an e-mail address, the reason for the visit, dates and days: health data, like an
    appointment. The address is encrypted with the organization's data key, bound to its row
    (`waitlist_entries.email_enc.<id>`), and found again through the same blind index; only
    `server/phi` decrypts it, with an audit row, to write to it. Destroying the keys makes it
    unreadable; closing the practice deletes it. The read-only role sees neither the address, its
    index, the token hash, nor what suits the person.
  - _Proof_: nothing is active before the code sent to the address is entered (the codes of a
    booking: 5 attempts, 3 e-mails). The registration is named by a 256-bit token of which only the
    hash is stored.
  - _Enumeration_: joining answers the same whether or not the address already waits; what differs
    (its place kept, its dates replaced) happens after the code, and nothing says so. The practice
    reads a number of people by reason.
  - _Links_: the withdrawal link holds the entry's random id and an HMAC. GET shows a page and
    changes nothing, so a mail scanner cannot withdraw anybody; POST withdraws, from that page or
    through `List-Unsubscribe-Post`. Whoever holds a forwarded e-mail can withdraw its recipient,
    and no more. The booking link names the agenda, the reason's id and the slot, never the person;
    it reserves nothing, and booking goes through the usual proof, code and overlap constraint.
  - _Abuse_: a proof of work, 5 registrations per 10 minutes per IP and 3 an hour per address, as for
    a hold; 1,000 people per agenda; 5 alerts per registration, 6 hours apart.
  - _Concurrency_: the job holds an advisory lock, then locks the agenda's row and its entries
    (`SKIP LOCKED`), so two runs never tell the same person twice. The slot is checked again when
    the e-mail leaves.
- **Replacements between practitioners (`FEATURE_LOCUM`, off by default, [locum.md](locum.md))**:
  - _Scoping_: every procedure needs a second factor; the practice's are scoped by the caller's
    organization and permission (`locum`), the locum's by the caller's own profile. An unknown id and
    somebody else's get the same `NOT_FOUND`. A draft and another practice's applications are never
    returned, nor one applicant to another.
  - _Eligibility_: the verified claim, the page, its owner and the account (not frozen) are read on
    every call and again in the transaction that accepts an application or a proposal. A person who loses a page
    to its rightful owner loses their profile and their engagements that are not over.
  - _Students' licences_: the second way to stand as a locum, approved by a platform administrator
    only, never their own request and never by a job. The typed facts and the last day are checked
    on the server; the document is sniffed, bounded, sealed and served like a claim's
    (`sealed-documents.ts`), read by administrators only, each opening audited, and never by a
    practice. Approved, not over and not frozen are read on every call and again in the transaction
    that commits, under the lock a revocation takes. One pending and one approved licence per person
    hold as partial unique indexes.
  - _Contact details_: account e-mails and the locum's phone are read only for the two sides of an
    engagement, until 30 days after its end, and not once it is cancelled. A locum's software and
    presentation reach a practice only with an application it received.
  - _Being found_: off until the person ticks it. A practice then reads, only from one of its open
    missions and within the person's own radius, their name, page, base town, distance, software and
    number of days that fit: never the calendar, the phone or the e-mail. An unknown id, a hidden
    profile and an ineligible one are skipped alike, and only counted. Favourites are read by their
    own side alone.
  - _Messages_: a conversation opens only from an application, a proposal or an engagement between
    the two sides, read again for the caller. Every call finds the caller's side from the conversation
    itself (the locum's account, or a member whose role has `locum: write`); anyone else gets
    `NOT_FOUND`. Texts are ciphertexts under the platform key, bound to their row, re-encrypted by
    `rotate-keys`, and never in an alert, a log or an error. Printed as text; only an address of this
    instance becomes a link. Deleting erases the ciphertext. Administrators do not see them: a report
    holds what the reporter writes.
  - _Notifications_: they hold a first day or a count, never a name, a place or a practice; the page
    they open checks the reader again. An alert of a message holds the sender's public page name.
  - _Concurrency_: decisions lock the mission, the profile, then the application, and name the
    revision they were taken on; a partial unique index and an exclusion constraint on half-days
    hold whatever the code does. A conflict names dates, never the other practice.
  - _Contracts_ (`FEATURE_LOCUM_CONTRACTS`): only the holder of the verified claim of the page named
    in a contract signs it, or the student it names, whose approved licence must cover the last day for
    either side to sign (read under a lock that a revocation waits for), with a second factor checked in the last 15 minutes and the hash of the
    document they read; the server makes the PDF again and compares. A trigger keeps a signed
    contract as it is, and the app's role cannot update or delete its trail. The PDFs are encrypted
    under the platform key and served by a route to the two sides only. It is a simple signature: the
    trail is evidence, not a presumption.
  - _Public generator_: anonymous, behind a proof of work and 10 requests an hour per client, 64 KB
    at most; the route stores and logs nothing it is sent.
  - _Data_: practitioners' data only, in a schema of its own that the import, read-only and jobs
    roles cannot use. Free texts are bounded, printed as text, and say that patient data is not
    allowed; nothing checks their content. Kept `LOCUM_RETENTION_MONTHS` (24) after the last day.
  - _Statements and fee notes_: read by the two sides of the engagement only, a draft by its writer
    only, the same `NOT_FOUND` for anyone else, downloads included (`/api/pro/locum/**`, private and
    never cached). Sending, answering and billing need `locum: engage`. Triggers refuse any change to
    an accepted statement and the app's role can neither update nor delete a fee note; numbers come
    from a row-locked counter. The CSV neutralises cells that a spreadsheet would run as a formula.
  - _Corrections_ (`FEATURE_LOCUM_CORRECTIONS`, [locum-corrections.md](locum-corrections.md)): the days
    worked before a cancellation count only once the other side confirms the very list it read. A
    credit note is a row of the append-only table of the fee notes, under the same counter. Both need
    `locum: engage`, and their notices carry the first day alone.
  - _Abuse_: 10 publications and 20 direct proposals a day per practice, counted under a lock; 30
    applications and 5 licence requests a day, 60 messages an hour and 5 reports of a conversation a
    day per person; one digest of new missions an hour at most per person, and one alert per
    conversation until it is read.
  - _Temporary access to an agenda_ (health data): a row of `locum.agenda_access`, never a member, so
    nothing that reads `directory.member` (team, notifications, feeds, transfer of a practice)
    counts it. `findMembership`, the guard of every procedure and upload route, compares its window
    with the server's clock on each request and checks the engagement, the profile and the account
    again, and for a student that the licence is approved and not past its last day, so that revoking
    it closes the agenda at once; the job only deletes what is over. `membershipCan` refuses everything but `agenda: read`
    and `agenda: write`, and a test lists the procedures that leaves; each of them is held to one
    practitioner and to the window (`StaffContext.scope`). Second factor, rate limits and the access
    log are the agenda's. Opening and ending an access are logged with its window. At most 7 days
    around the engagement; granted and cancelled under the same lock.
  - _The locum's name_ is printed only with their consent, read from the engagement on each
    rendering, with the page's cache tags expired when it is withdrawn or the engagement cancelled.
  - _Practical notes_: an obvious code or password is refused on the server; the check is a help
    against carelessness, not a guarantee. Read by the locum while the engagement is confirmed only.
- **Alerts about new patients (`FEATURE_NEW_PATIENT_ALERTS`, off by default,
  [new-patient-alerts.md](new-patient-alerts.md))**:
  - _Data_: an e-mail address with a kind of care and a town, which may say something about health.
    The address is encrypted with the platform key, bound to its row, and found again through a keyed
    hash of its own. Only the app's role reads these tables. It is erased when the alert stops, after
    24 hours without a confirmation, and 180 days after the last one, with the feature off too.
  - _Proof and enumeration_: nothing is sent before the button behind the emailed link is pressed. The
    form gives every address the same answer; what differs is said by e-mail.
  - _Links_: a random id and an HMAC. GET changes nothing. Whoever holds a forwarded message can change
    or stop its recipient's alerts, and never reads the address.
  - _Abuse_: a proof of work, 5 requests per 10 minutes per IP and 3 an hour per address, 5 alerts per
    address, one message a day.
  - _What practitioners learn_: a number, from 5 people on, rounded down to a multiple of 5.
- **Collaborations, associations, successions (`FEATURE_OPENINGS`, off by default,
  [openings.md](openings.md))**:
  - _Scoping_: the same second factor, permission (`locum`) and eligibility as the replacements, read
    on every call. A draft, an unknown id and somebody else's get the same `NOT_FOUND`; nobody reads
    who else answered.
  - _A practice that leaves its name out_: another practitioner is answered neither its name, page,
    organization, place, address nor postcode, not even as an id. Distances are measured to the centre
    of the town, so that several searches never narrow the place down. The text is refused when it
    holds the first or family name, an e-mail address, a link or a phone number, and is checked again
    on publication. The public page goes further: it names nobody but a succession that asked for it,
    and checks the text of the other kinds in the same way. None of this is a guarantee: in a small town, the profession and the town may be enough,
    and the form says so.
  - _Contact details_: each side reads the other's account e-mail once the practice accepted the
    contact, until 30 days after the opening ends, and not once the answer is taken back. Accepting
    needs `locum: engage`, and both pages are checked again.
  - _Answers_: ciphertexts under the platform key, bound to their row, re-encrypted by `rotate-keys`,
    never in a notification, a log or an error. Taking one back erases it.
  - _Notifications_: no name, no town, no kind, no text: what happened, and the page that says the rest.
  - _Concurrency_: decisions lock the opening, then update the answer only while it is pending; a
    unique index holds one answer per person; publications are counted under the organization's lock.
  - _A contested page_: its openings are withdrawn when it goes back to its rightful owner, and the
    answers given under that name are erased.
  - _Abuse_: 10 publications a day and 10 openings on show per practice, 30 answers a day per person.
- **Reminders by text message (`FEATURE_SMS`, off by default, [sms.md](sms.md))**:
  - _To confirm before it is turned on_: the provider, chosen by the publisher, its contract (GDPR
    art. 28), where it processes the data, how long it keeps numbers and texts, and whether the
    hosting rules for health data apply to it. It receives the patient's number and the text in
    clear, as the operators do.
  - _Data_: the text says the date, the time, the practice's name and the link of the appointment. A
    practice's name may tell its specialty: its owner sees the message before turning the reminders
    on. The link opens the appointment for whoever holds the phone, as the one of the e-mails does.
  - _Number_: never copied. It is decrypted by `server/phi`, with an audit row, when the message leaves;
    the outbox holds ids, a state and an error code, never the provider's words.
  - _Consent_: a box never ticked in advance, kept per appointment, withdrawn from the appointment's
    page. Consent, state and settings are read again under lock just before the request.
  - _Twice_: a row is claimed with a lease, unique per appointment, and never sent again once the
    provider may have taken it.
  - _OVHcloud's access_: a service account (OAuth2 client credentials) whose policy allows one action,
    sending, on one SMS account. Its secret goes only to OVHcloud's token address, over https and
    without following a redirect; the token stays in memory, and neither is ever logged.
  - _Delivery reports_: a public route that only writes "delivered" or "undelivered" on a message
    already handed over. The gateway signs them (HMAC-SHA256, 5 minutes); OVHcloud's carry a key in
    their address, compared in constant time, which a proxy's log of query strings would keep.
  - _Abuse_: French mobile numbers only, behind the proof, the code and the limits of a booking; a cap
    of message parts a month per practice, which the server bounds.
- **Messages between professionals (`FEATURE_MESSAGING`, off by default,
  [messaging.md](messaging.md))**:
  - _Scoping_: a second factor and a claimed page, read on every call and again under lock before a
    write. A conversation answers its two people only: an unknown id, somebody else's, an
    administrator's request and a former owner's get the same `NOT_FOUND`.
  - _What the other side does not learn_: a refusal, a block before any answer and the absence of an
    answer read the same; a blocked person reads that the conversation is closed, not by whom. A page
    unknown, unclaimed or opted out gets one answer. Someone who opens a page by its address and then
    finds no composer may still guess that its owner opted out: the claim itself is public.
  - _Search_: the claims only, with what the public page prints, never an e-mail address; 20 results,
    100 searches an hour.
  - _Messages_: ciphertexts under the platform key, bound to their row, re-encrypted by `rotate-keys`,
    never in a notification, a log or an error. Printed as text; only an address of this instance
    becomes a link. Administrators receive what a person writes when reporting, never the messages.
  - _Concurrency_: both accounts, then the conversation, then its messages are locked in that order; a
    unique index holds one conversation per pair.
  - _A contested page_: its former owner stops taking part at once, and the alerts that gave their name
    are deleted.
  - _Abuse_: 10 first messages a day, 60 messages an hour, 5 reports a day per person.
- **The API for professionals' software and the objections to commercial contact (`FEATURE_PRO_API`,
  `FEATURE_PRO_API_PAGE`, off by default, [pro-api.md](pro-api.md))**:
  - _Keys_: 256 random bits shown once, SHA-256 only in the database, always with an end, revoked at
    once. A key reads the parts it was given and writes nothing. Both quotas are one atomic statement
    each; without a valid key, 60 attempts a minute per client.
  - _What it can read_: registers on an allow-list that is closed by default, through one condition
    (`served`, `server/pro-api/directory.ts`): never a withheld, suppressed or unindexed page, never
    what an owner wrote or a phone they hid. Answers are `private, no-cache`.
  - _Input_: strict schemas, an unknown or repeated parameter refused, bound parameters only, a radius
    of 50 km and 200 rows at most. An error names neither the query nor its values in the logs.
  - _Requests for access_: ciphertexts under the platform key, bound to their row, re-encrypted by
    `rotate-keys`, each reading audited, deleted after 12 months.
  - _Objections_: keyed hashes (HMAC, a key of their own derived from `BLIND_INDEX_KEY`), so a copy of
    the database does not let numbers be tried. The form never says whether an address is already on
    the list or a page exists. A list being checked is neither stored nor logged.
- **Pages of territories (`FEATURE_TERRITORIES`, off by default, [territories.md](territories.md))**:
  - _Scoping_: a second factor, and the membership of the territory read on every call; its role opens
    nothing of a practice. Only a platform administrator names the places, links an editor (an account
    whose address is verified), publishes and suspends, and each of these is in the audit log.
  - _What goes online_: the revision an administrator read, under a row lock; a text changed meanwhile
    is refused. Plain text with a few formats, printed as text: no HTML, no link in it. The website is an
    `http` or `https` address without credentials, and the logo is re-encoded.
  - _What it says of people_: no name, town, profession or fee of a replacement; "fewer than 5" from one
    to four replacements, claimed pages or practitioners who take new patients; the days asked for, from
    five practices on only. Two areas that differ by one town can still be subtracted from each other
    above five: an administrator chooses the places.
  - _The frame_: any site may frame it. No script, no cookie, no form, nothing of an account.
- **The phone assistant (`FEATURE_VOICE_ASSISTANT`, off by default,
  [voice-assistant.md](voice-assistant.md))**:
  - _Hosting_: what a caller says is health data. HDS-certified hosting of the whole chain, the
    model included, is to confirm before any real call. The code takes none without
    `VOICE_WORKER_SECRET`.
  - _The worker's API_ (`/api/internal/voice/*`): HMAC-SHA256 over the time, the path and the body, five
    minutes of tolerance, each signature accepted once, bodies of 16 KB at most. A turn is numbered,
    taken under a lease, and answered the same way when it is sent again.
  - _What the model can do_: its words are never trusted. Tools check their input and the step of the
    call; a booking needs a time held and read back, and a yes in a later turn. It never receives the
    caller's number, a cancellation code, an e-mail address or another patient's data. What a caller
    says can still try to steer it: the worst it reaches is what a caller may do anyway.
  - _What it says_: emergencies are searched before it is asked anything; figures no tool gave and
    wordings of advice are replaced. Both are lists of wordings, not a guarantee.
  - _Cancelling by phone_: six digits, stored salted and hashed, five tries a day for one time of one
    practice, 30 an hour for the practice; a wrong code and a wrong time get the same answer.
  - _Data_: number, conversation, transcript and messages are ciphertexts under the practice's key;
    the first two are erased when the call ends. A database check refuses an ended call that still
    holds a number. Readings by the team are logged; the read-only role sees no ciphertext, number or
    hash. Errors carry neither the words of the call nor the answer of the model's server.
  - _Scoping_: messages and calls need the resource `calls`, which a locum's temporary access never
    has; settings and trials are the owner's. A trial writes nothing but itself.
  - _Abuse_: five live calls per practice, 10 minutes, 40 turns and 400,000 tokens per call, three
    messages per call, six holds an hour per number, 30 trials an hour per practice.
- **The practitioner's own calendar (`FEATURE_CALENDAR_SYNC`, off by default)**:
  - _Requests to addresses people type (SSRF)_: every request goes through
    `booking/calendar-sync/safe-request.ts`: https with a valid certificate, the name resolved once,
    refused when any of its addresses is not public (IPv4 special ranges, everything outside
    `2000::/3`, 6to4, Teredo, cloud metadata), and the connection made to the address checked, not to
    the name. Each redirect goes through the same checks, three at most. 10 seconds, 5 MB, no
    compression. `CALENDAR_SYNC_ALLOW_PRIVATE_HOSTS` opens the private ranges only. The answer is
    never shown: the interface gets one of five error codes.
  - _Credentials_: address, user name and password encrypted with the practice's data key, returned by
    no procedure, deleted with the link, the practice, or when the page changes hands. They are sent
    to the origin the practitioner typed only: an account served from another one stops there, shows
    its address and waits for their agreement.
  - _Hostile content_: XML with a document type declaration is refused and no entity is expanded;
    recurrences run under a budget of steps, since some rules never match a day.
  - _Data_: titles, places, guests and notes are dropped before the file is parsed. Only merged busy
    ranges are stored. Events written out say "Appointment", the type if asked, never the patient.
  - _Booking_: busy times enter the slots through one query and are checked again in the transaction
    of the hold, under the practitioner's lock that a reading takes too.
  - _Abuse_: 20 links or account readings an hour per person, 5 refreshes per 10 minutes per calendar.
  - _Google and Microsoft accounts (docs/calendar-accounts.md)_: authorization code with PKCE. The
    state works once, for ten minutes, for the session and the account that left, and the role is
    checked again on return; the database keeps its hash, and the verifier is derived from it with a
    server key. No account is created, linked or signed in. The return page drops the code and the
    provider's message, and never forwards them. Requests go to four fixed origins, follow no
    redirect, and an address found in an answer is only used on Microsoft Graph's own.
  - _Their tokens_: encrypted like the passwords, never in an error nor a log. They are
    renewed one request at a time for a link (advisory lock), and a new access given meanwhile wins. A removed link, a closed practice or a
    page that changes hands queues the revocation at Google in the same transaction, under the
    platform key, until it succeeds or five hours pass; Microsoft has no such request, which the
    settings say.
  - _Their permissions_: free/busy and a calendar of our own at Google. Microsoft cannot limit writing
    to one calendar: the application only ever names the one it created.
- **Consultations by video (`FEATURE_TELECONSULTATION`, off by default)**:
  - _Entering a call_: the patient needs the token of their appointment page, which browsers keep in
    the fragment, and the practitioner's admission; the practice's side needs the agenda's write
    permission and a role that gives care. Neither gets a token for the media server outside the
    link's hours, except to come back to a call under way, for two hours after the planned end.
  - _Tokens of the media server_: one random room, one role, two minutes, no name; neither side can
    create, list or record rooms. A browser's token is in the query string of its connection: the
    reverse proxy must not log it.
  - _Camera and microphone_: refused by `Permissions-Policy` everywhere but on the call's two pages,
    the only ones whose policy names the media server.
  - _Data_: the room's name is erased at the end of the call and never logged; media is encrypted to
    the server, not end to end.
  - _Abuse_: 240 requests a minute per address, 30 connections per side per 10 minutes for one call.
- **Minimisation of removed practitioners (issue #116, GDPR art. 5(1)(c))**:
  - _What stays_: the `directory.suppressions` row only (country, id scheme, national id,
    reason `objection` or `owner`, who recorded it, when). On a confirmed objection
    (`decideRemoval`) or an owner's removal (`setOwnerRemoval`), the same transaction calls
    `directory.purge_suppressed_practitioners(ids)` (migrations 0023 to 0025), which deletes the
    places of practice (activities, then the sites nobody else links to and no agenda uses), the
    qualifications, Ameli fields, owner content, former slugs, page, search entry, page views,
    error reports, removal and contact requests, the person's lines in the last import's
    staging and quarantine tables (a quarantined line matches on a whole `|`-separated field
    equal to the RPPS or national PP id, never on a longer number containing it), then the row
    itself with the claims on it. The decision email's address is decrypted before the request
    goes.
  - _Bare rows_: a row still held by something with its own retention is kept, never
    published, without registry enrichments, page or places: the claim of its owner (who may
    restore it from their space; their account shows its name and RPPS) or an agenda
    (`care.calendars` restricts the delete; the places that agenda uses stay linked). It keeps
    only its owner's verified claim: every other claim on it (in progress, contesting,
    rejected, withdrawn) goes with its checks and documents, whose objects are queued for
    deletion (integration test). The first
    purge after nothing holds it any more deletes it: the account deletion runs one, and every
    import runs one over all suppressions (at the latest a week later). No foreign key is
    broken: appointments keep the booking retention, organizations and accounts their own.
  - _The function_: `SECURITY DEFINER` with `search_path = pg_catalog, pg_temp`, executable by
    `apercura_app` and `apercura_etl` only (not the read-only or jobs roles, nor `PUBLIC`;
    integration test). It lets the import delete what it may not delete itself, and only ever
    for national ids of `directory.suppressions`, which that role may read but not write. It
    returns the cache tags (page, listings, establishments) computed before the links go; the
    app expires them with the sitemaps and rebuilds the listing counts
    (`refresh_landing_pages`); while an import holds its advisory lock, the rebuild is queued
    in `directory.landing_refresh_requests` (cache tags only) and `jobs:tick landing-counts`
    runs it once the lock is free, then expires those listings and the sitemaps.
  - _Concurrency with the import_: the import updates sites then practitioners, a purge locks
    the practitioner then deletes its sites, so a removal confirmed during an import could wait
    for the whole run or deadlock with it (and Postgres could abort the import). A removal
    (`removalTransaction` in `gdpr/service.ts`) therefore reads `pg_locks` and refuses to start
    while the import's lock is held, without taking it (an import starting at that moment never
    fails), and sets `lock_timeout` to 5 s for any other lock. Both end in `BUSY` with nothing
    changed, and the administrator or owner sees "try again after the import" (integration
    tests: an import lock held, a practitioner row held). The purge after an account deletion
    follows the same rules and never fails the request, the account being already gone: the
    next import finishes it.
  - _Audit_: each purge by the app writes `practitioner.purge` to the platform audit log: the
    actor, the removal request or account it follows, and the counts (rows deleted and kept,
    sites, storage objects, claims) in `details`. Never a practitioner id, a name or a national
    id: the event outlives the data. The import's purges are counted in `etl_runs.stats`.
  - _Storage_: the photo and unpurged claim documents of a deleted row are queued in
    `directory.storage_deletions` (keys only, no grant to the import); the app deletes them
    right after the commit, and `jobs:tick claim-documents` retries what is left.
  - _The import_: reads the suppressed ids of its country and scheme before the files and
    drops their lines while parsing, before staging or quarantine (`etl_runs.stats
    .suppressedLines` counts them per country and file; the staging volume guards add them back
    so a suppression never looks like a shrinking file). It runs the purge as a safety net
    (a suppression added by hand, or confirmed while it loaded) and makes a row whose
    suppression was withdrawn active again.
  - _Public answer_: a removed page answers 404 with `noindex`, the same as an unknown or a
    withheld page (#104), and leaves every sitemap (e2e `claims.spec.ts`).
  - _Existing rows_: migration 0023 purges the rows suppressed before it, once (a handful,
    found through the unique national id index; `lock_timeout` 5 s, forward-only). Migration
    0025 replaces the function in place (same signature, `SECURITY DEFINER`, search path and
    grants, integration test), forward-only with the same `lock_timeout`.
  - _Owner's confirmation_ (issue #119): the editor removes a page only from an alert dialog
    (labelled, focus trapped and restored, Escape cancels) that lists what is deleted and how a
    restored page comes back, with a box to tick first; `profile.setRemoved` refuses a removal
    (`CONFIRMATION_REQUIRED`) unless the request sends back the page's own RPPS number, so a
    stray or forged request without it changes nothing (integration and e2e tests). A cached
    miss of a known practitioner is tagged by id, so the import that brings a restored page
    back expires it at once.
  - _Withdrawal_: deleting the suppression (the owner's "restore", or an administrator in SQL
    for an objection, `docs/data-import.md`) lets the next import recreate the page.
- **Rate-limit hygiene (issue #66)**:
  - _Better Auth's counters_ (`server/auth/rate-limit-storage.ts`, migration 0017): Better Auth
    keeps limiting sign-in, sign-up, verification emails, second factors and passkeys per
    address and path, with the same rules, but through our own storage: one atomic
    `INSERT … ON CONFLICT DO UPDATE` per hit on `directory.auth_rate_limit`, keyed
    `auth:{HMAC-SHA256 of the address}|{path}` (`authRateLimitKey`). The HMAC key is
    `RATE_LIMIT_KEY`, or one derived from `BETTER_AUTH_SECRET` when it is unset, so the
    counters stay shared across instances and restarts as before. Migration 0017 deletes the
    rows stored before with raw addresses (counters of an hour at most: a client mid-window
    starts a new one). A test signs in against a real database and finds no address in the
    table.
  - _Purge_ (`purgeExpiredRateLimits` in `server/rate-limit.ts`, `jobs:tick rate-limits`):
    both tables record each row's window; under its advisory lock the job deletes the rows
    whose window has elapsed, which the limiters count as zero anyway, and nothing else. It
    runs with the app role, which already holds `DELETE` on both tables (`apercura_jobs` holds
    no table privilege and gets none).
- **Home visits (issue #75)**: a new patient field, the address of a home visit.
  - _Storage_ (`care.appointments.patient_address_enc`, `patient_commune_enc`, migration 0018):
    the street address (number, street, floor, door code) and the INSEE code of the commune
    are sealed by `server/phi` like the name and contact (organization data key, AAD
    `appointments.<column>.<id>`), so key rotation needs nothing new: `rotate-keys` re-wraps
    the data keys and the address never changes. Nothing else holds them in clear: no blind
    index, no event data, no audit field value, no log line, no outbox row; an integration
    test scans every text column of `care` for the address. The read-only role sees the
    ciphertext columns only, as for the other `*_enc` fields.
  - _Area check_ (`server/booking/home-visit.ts`): the service area is a list of communes
    (INSEE codes of `directory.places`), not a radius, so the patient chooses their commune
    from it and the address is never geocoded (no third party sees it). `booking.hold`
    refuses a commune outside the area (`OUTSIDE_AREA`) or a missing address before it holds
    a slot or encrypts anything.
  - _Who reads it_: the practice only, in the agenda (`agenda.list` decrypts it when the range
    holds a home visit, audited with `patient_address_enc` and `patient_commune_enc` in the
    row's fields). Patient emails, the `.ics` files and `/rdv` print "À domicile — <commune>"
    and never the street; practice emails print "À domicile" only (no patient data there, as
    before); the private calendar feed carries no place at all.
  - _Travel time_ (`travelConflict` in `packages/core/src/booking/occupancy.ts`,
    `server/booking/travel.ts`): each appointment freezes its place and travel time. Its
    occupied range holds the travel after a visit (the overlap constraint keeps ranges apart);
    the travel before a visit, needed only next to an entry that does not travel, is checked by
    every booking write inside the practitioner's serialized transaction and answered like an
    overlap. Rescheduling keeps the frozen travel time and refuses a type that changed place
    since the booking.
  - _Erasure_: the purge clears both columns with the rest of the patient's details (24 hours
    for an unverified booking, `purge_after` otherwise); a closed practice deletes the rows.
- **Rounds of home visits (`FEATURE_HOME_ROUNDS`, off by default)** ([home-rounds.md](./home-rounds.md)):
  - _A hash of the commune_ (`care.home_visits.commune_bidx`): HMAC-SHA256 with the
    organization's index key, so that free times are worked out without decrypting an address per
    visitor. Communes are few and public: whoever holds the key can read them back, whoever holds
    the database alone cannot. Compared with the practitioner's service areas only, not readable by
    `apercura_readonly`, deleted by the purge and with the appointment.
  - _What the public sees_: a home visit is offered only at times that suit every commune of the
    service area. Times that depended on the commune asked for would have let a visitor find, one
    commune after another, where the practitioner is expected.
  - _Who reads the round_: the rights, the limit and the audit purpose of `agenda.list`, one calendar
    at a time, a locum within the dates of the replacement. Entries that are not home visits are not
    decrypted.
  - _Moves_: only visits marked by the practice, with the revision it saw, all or none, in the
    practitioner's serialized transaction and under the overlap constraint.
  - _Routing server_ (`ROUTING_URL`, chosen by the operator, never by a user): receives the centres of
    communes, called by the scheduled job only, 10 seconds per request; its answer is validated.
  - _Map application_: the `geo:` address is built when the button is pressed, with the first line of
    the address and the commune, and the page says what it hands over.
- **Configuration**: production refuses to start without
  `BETTER_AUTH_SECRET`, or with any secret shorter than 32 characters;
  development services listen on 127.0.0.1 only.

### Tests added

- `trpc/procedure-access.test.ts`: lists every procedure of the app router
  with its required access (public, signed in, second factor, member with
  given permissions, platform administrator) and calls each one signed out,
  without a second factor, as a non-member and as a non-administrator.
- `server/phi/boundary.test.ts`: the Biome rule and its exemptions are still
  configured; Node ciphers appear in the crypto package only; the package root
  does not export decryption; platform-key data is opened by the claims and
  GDPR services only.
- `server/database-roles.integration.test.ts`: the import cannot read `care`,
  accounts or claims, nor rewrite practitioner-owned columns; the read-only
  role writes nothing and reads no column that looks like a secret (a scan,
  so a new secret column fails until a migration hides it); both audit logs
  are append-only for the app; nothing is granted to `PUBLIC`.
- `server/retention.integration.test.ts`, `server/booking/closure.integration.test.ts`,
  `server/mail/smtp-options.test.ts`, `server/auth/client-ip.test.ts` (#63): retention of
  reports, removal requests and both audit logs, and who may purge them; a practice closed
  end to end (cancellation emails, feed revocation, purge without foreign key errors, audit
  rows kept, deadline); TLS rules and a STARTTLS-less server refused at start; session IP
  truncation. `database-roles.integration.test.ts` also checks the jobs role, the session
  columns hidden from the read-only role and the SQL truncation against the app's.
- `server/phi/rotation.integration.test.ts`: data under the old key opens
  after the rotation starts (data keys unwrap with the old master key),
  `rotateKeys` moves everything, and everything opens once the old key is gone.
- Unit tests for the policy builder, cross-site checks, body caps, error
  redaction, SMTP summaries, JSON-LD escaping, per-address keys, session
  lifetime and the FINESS URL check; integration tests for feed revocation,
  revalidation replay and stored SMTP errors; `e2e/security.spec.ts` for
  headers, nonces, CSP violations, cross-site refusals and body caps.

## MCP endpoint (`/mcp`)

Added after the review (December 2026, [ADR 0003](adr/0003-mcp-server.md),
[docs/mcp.md](mcp.md)): a public, read-only MCP server for AI assistants, served by the web app.

- **Read-only and public data only.** Four tools over the same query functions as the public
  pages; no write, no hold, no patient field in either direction. A withheld, suppressed or
  unknown page answers `NOT_FOUND`, a `noindex` page `NOT_AVAILABLE`; owner-hidden phones and
  fields stay hidden; search results carry no phone; free times only, never taken ones. The
  agenda is read only after the page's visibility and its open booking are checked.
- **Booking stays on the website.** Results link into the booking panel with a preselection
  (`?rdv=1&agenda=&motif=&creneau=`) that the page parses strictly and checks against the
  server's open calendars, active types and free times; the hold still needs the ALTCHA proof
  and the email code.
- **No identity.** No cookie, session or `Authorization` header reaches the server (they are
  dropped); stateless transport, nothing kept between requests.
- **Origin and CORS.** A request without `Origin` is accepted (server-side clients); one with
  `Origin` must carry a well-formed http(s) origin, else 403. CORS is `*` without credentials:
  the endpoint holds nothing a page could read on someone's behalf.
- **Abuse.** 60 calls a minute and 1,000 an hour per keyed IP hash (own buckets `mcp` and
  `mcp-hour`), plus the booking reads' own limit; 64 KiB body cap; 10-second tool timeout;
  result sizes capped. Errors are tool results with stable codes; an unexpected error's message
  never reaches the client.
- **Headers and logs.** The API's content security policy, `X-Robots-Tag: noindex, nofollow`,
  `Cross-Origin-Resource-Policy: cross-origin`, `Cache-Control: no-store`; the proxy does not
  localize the path. Logs carry a failed tool's name and the error's kind and first frame, never
  the body or the arguments.
- **Tests**: `apps/web/src/server/mcp/server.test.ts` (tools, visibility rules, rate limits,
  error redaction, the HTTP layer with the SDK's client and raw JSON-RPC: origins, preflight,
  body cap, dropped headers), `mcp.integration.test.ts` (visibility through the real read
  model), `components/booking/preselection.test.ts`, and `e2e/mcp.spec.ts` (a slot link opens
  the panel on that time).

## Residual risks

- **Cached public pages run inline scripts.** Their policy needs
  `'unsafe-inline'` for scripts; it is mitigated by plain-text rendering of
  every owner and registry field, React's escaping and `nosniff`. Revisit
  when Next.js can hash the inline data scripts of prerendered pages.
- **`style-src 'unsafe-inline'`** on every page (React `style` attributes,
  widget styles): CSS injection stays possible where markup injection is.
- **Calendar feeds** are bearer URLs read by the calendar provider's servers
  (Google, Apple), outside the HDS perimeter; they carry initials and the
  reason by default and full names only if the owner turns them on. A second
  factor cannot protect them; rotation and revocation are manual.
- **Patient emails** leave the HDS perimeter through the SMTP provider and the
  patient's mailbox; their content is minimal by design (practitioner, date,
  time, the practice's address or "À domicile — <commune>" for a home visit,
  manage link) and must be validated in the DPIA.
- **Client IP behind proxies**: `TRUSTED_PROXY_COUNT` too low makes every
  visitor share one rate-limit bucket (booking holds, sign-ins); too high lets
  clients choose their address. It must match the deployment.
- **Pro Santé Connect**: state, PKCE, nonce, issuer and ID-token signature
  checks are Better Auth's `genericOAuth`; only the `SubjectNameID` matching
  is ours. The ANS qualification and the pentest must exercise this flow.
- **Platform administrators** read claim documents, reports, removal requests
  and "I am this practitioner" contact requests (audited in
  `platform_audit_events`): a governance matter (few people, second factor,
  review of the log).
- **Page statistics are approximate by design**: a determined script that
  spreads over many addresses and spoofs a browser can still add views
  (bounded per address); the figures are shown as an order of
  magnitude, never used to rank pages. A restart of the process forgets the
  in-memory limits.
- **MCP clients** see what the public pages show, through a third party (the assistant's
  provider): the same exposure as the pages, with nothing about patients. A crawler can use
  the endpoint as it can the pages, within the same order of rate limits.
- **Practice site addresses**: an address the owner changes, or leaves by deleting their account,
  can be taken at once by another verified practitioner, so a printed link may then open a
  colleague's site. The editor says so before the change; a holding period would need a list of
  former addresses.
- **Keys** live in environment variables of the host; `BLIND_INDEX_KEY`
  cannot be rotated without rebuilding the indexes. Backups keep purged data
  until their own expiry.
- **Audit log retention** (I-6, fixed): the purge needs `DATABASE_URL_JOBS` in
  every deployment; without it the jobs skip it with a warning. Backups keep
  purged rows until their own expiry.

## Recommendations

Before opening booking to patients:

1. **HDS**: run production (app, database, jobs, object storage, backups) on
   the HDS-certified host under a signed hosting contract; keep `PUBLIC_HDS_HOST`
   unset until then. Store the master keys in the host's secret manager, with
   restricted access and a written rotation and incident procedure.
2. **DPIA (AIPD)**, mandatory for health data at scale (draft:
   [legal/dpia-draft.md](legal/dpia-draft.md)), covering at least:
   the content of patient emails and `.ics` files, the calendar feed and its
   default fields, retention (90 days by default, 30 to 365) and backups, the
   platform administrators' access to claim documents, IP hashing in audit
   rows, the SMTP and map tile providers, and the breach procedure (CNIL
   notification within 72 hours). Appoint the DPO and keep the records of
   processing up to date.
3. **Penetration test** by an external team, in a staging environment with
   synthetic data: authentication and second factor (including Pro Santé
   Connect in the ANS sandbox), session handling, the booking flow and its
   limits, manage links, IDOR on every id, the calendar feed, uploads and
   claim documents, admin paths, CSP and headers, and the database roles.
4. **HSTS preload** once the production domain is final; publish a
   `/.well-known/security.txt` with a contact and a disclosure policy.
   _Done in the code (issue #34): `security.txt` is served with a contact, the policy and
   an `Expires` 180 days ahead; `HSTS_PRELOAD=true` adds `preload` in production. The
   preload submission itself is a founder step ([launch checklist](launch-checklist.md))._
5. **CodeQL** with the `security-extended` query suite, GitHub secret
   scanning with push protection, and Dependabot (already on) for every
   ecosystem in the repository.
6. Close I-5 (claim PDFs as attachments). I-6 (audit retention task) is fixed (#63): set
   `DATABASE_URL_JOBS` in every deployment.
7. Set `RATE_LIMIT_KEY` and `ALTCHA_HMAC_KEY` explicitly in every deployment
   (they are random per process otherwise) and check `TRUSTED_PROXY_COUNT`
   against the actual proxy chain.
