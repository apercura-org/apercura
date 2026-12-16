# Alerts about new patients

A patient who finds nobody can ask to be told when a practitioner nearby starts to say that they take
new patients. No account, France only. Off by default: `FEATURE_NEW_PATIENT_ALERTS=true` turns it on.

The statement is the one owners make about their own page
([public-site.md](./public-site.md#new-patients)). Nothing is guessed: somebody who states nothing is
never announced.

## For the patient

1. A link leads to the form, `/fr/alerte-nouveaux-patients`, with the kind of care and the town of the
   page it is on: a town's listing (and Paris's), a search that finds nobody there or nobody who says
   yes, and the page of a practitioner who takes nobody or has a waiting list. A department's listing
   has none: a distance from it would mean nothing. The form is a page of its own, so the public pages
   load no more JavaScript.
2. The form asks for an e-mail address and a distance: 10, 20 or 50 km as the crow flies from the
   centre of the town, the limit included.
3. A first e-mail holds a signed link. The page it opens has the button that confirms. Nothing is
   active before it, and an address never confirmed is erased after 24 hours.
4. Once a page starts to say yes, a message names it: name, kind of care, town, date of the statement
   and link, nearest first. The message says that it is neither a recommendation nor a ranking. It holds
   20 pages at most, then links to the search.
5. The link of every message shows what the address asked, and changes the distance, stops one alert or
   stops everything. Mail clients have their own button for the last (`List-Unsubscribe`).

## Rules

They are in `@apercura/core/new-patient-alerts`; the limits of requests are in
`apps/web/src/server/new-patient-alerts/config.ts`.

| Rule                          | Value                                              |
| ----------------------------- | -------------------------------------------------- |
| Messages to one address       | one a day at most, the offer to go on included     |
| The same page announced again | not within 60 days, however often it changes       |
| Life of an alert              | 180 days after its last confirmation               |
| Offer to go on                | one message, 14 days before the end                |
| Address never confirmed       | erased after 24 hours                              |
| Alerts per address            | 5                                                  |
| Requests                      | 5 per 10 minutes per client, 3 an hour per address |

- **News** is a statement that was not "yes" when the job last looked and is now. Confirming an
  unchanged statement is no news. Neither is what already said yes when the alert was confirmed: the
  search shows it.
- What counts as "yes" is what the public pages show: a claimed and published page, a place its owner
  does not hide, a statement confirmed within 90 days. A general practitioner who takes new patients but
  **not** as their family doctor is left out: a regular doctor is what people wait for.
- A page left out because it was announced less than 60 days ago is not announced later for the same
  change: only a new change counts.

## For the practitioner

Nobody is told who waits. The form where a practitioner states whether they take new patients
(`/pro/horaires`) says how many people asked nearby for their kind of care, from 5 people on, rounded
down to a multiple of 5.

## Data

Four tables of the `care` schema, readable by the app's role only:

- `new_patient_alert_recipients`: the address, encrypted with the platform key and bound to its row, a
  keyed hash that keeps it unique, and the time of the last message;
- `new_patient_alerts`: the kind of care, the town, the distance, the language, and the dates of the
  confirmation and of the offer to go on;
- `new_patient_alert_pages`: the pages an address was told of, for 60 days;
- `new_patient_openings`: the statements that say yes, as the job last saw them. No patient there.

Nothing else is kept about the person. The address goes with its last alert, when it is stopped, when it
ends, or when the mail server says that it does not exist. It is never logged, and no statistic counts
it. Key rotation encrypts it again like every other protected column.

The link holds the random id of the address's row and its signature. Whoever holds a forwarded message
can change or stop its recipient's alerts, and no more: the page never shows the address. Opening it
changes nothing, as mail scanners open every link; only its buttons do. The form always gives the same
answer. That an alert already runs, or that there are five, is said by e-mail alone.

## Running it

Set `FEATURE_NEW_PATIENT_ALERTS=true` for the app and the scheduler, and recreate both. It needs the
encryption keys (`ENCRYPTION_KEYS`, `ENCRYPTION_ACTIVE_KEY`, `BLIND_INDEX_KEY`), `ALTCHA_HMAC_KEY` and a
mail server; without the encryption keys it stays off. It does not need `FEATURE_BOOKING`.

Before turning it on, add this processing to the privacy page (`PrivacyPage` in the catalogs), which
does not describe it yet: only the form does. The record is
[C-4m](./legal/records-of-processing.md#c-4m-alerts-about-new-patients), whose legal basis is to be
confirmed.

The links are on cached pages: one rendered before the change shows the link once it is rendered again.

`jobs:tick new-patient-alerts` runs with the others every 5 minutes. It erases what is over, records the
statements that turned to yes, offers to go on, then sends the day's messages, 500 of each at most per
run. Three failures in a row end the run, and the next one tries again.

Turned off, the pages answer 404, the procedure `NOT_FOUND`, and nothing is sent. The job still erases
everything in time.
